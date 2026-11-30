import {
  ConflictException, ForbiddenException, Injectable, Logger, NotFoundException,
  type OnApplicationBootstrap, type OnModuleDestroy,
} from '@nestjs/common';
import type { ListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.module';

const HOUR = 3_600_000;
const details = {
  listing: { select: { ownerId: true, title: true, status: true } },
  message: { select: { text: true, createdAt: true } },
} satisfies Prisma.ReservationInclude;
type Booking = Prisma.ReservationGetPayload<{ include: typeof details }>;
type Tx = Prisma.TransactionClient;
type End = 'cancelled' | 'expired' | 'transferred';

function view(b: Booking, actor: string) {
  return {
    id: b.id, listingId: b.listingId, listingTitle: b.listing.title, status: b.status,
    role: b.listing.ownerId === actor ? 'owner' : 'borrower',
    createdAt: b.createdAt, expiresAt: b.expiresAt, closedAt: b.closedAt, message: b.message,
  };
}

@Injectable()
export class ReservationsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReservationsService.name);
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;

  constructor(
    private readonly db: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(actor: string) {
    const rows = await this.db.reservation.findMany({
      where: { OR: [{ borrowerId: actor }, { listing: { ownerId: actor } }] },
      include: details, orderBy: { createdAt: 'desc' },
    });
    return rows.map((b) => view(b, actor));
  }

  reserve(listingId: string, actor: string) {
    return this.db.$transaction(async (tx) => {
      const listing = await this.lockListing(tx, listingId);
      if (listing.ownerId === actor) throw new ForbiddenException('Це ваша річ');
      const now = new Date();
      const previous = listing.status === 'reserved' ? await this.active(tx, listingId) : null;
      if (previous && previous.expiresAt <= now) {
        await this.finish(tx, previous, 'expired', now, [previous.borrowerId, listing.ownerId], 'available');
      }
      const changed = await tx.listing.updateMany({
        where: { id: listingId, status: 'available' },
        data: { status: 'reserved', lastActivityAt: now },
      });
      if (!changed.count) throw new ConflictException('Оголошення вже недоступне');
      const b = await tx.reservation.create({
        data: { listingId, borrowerId: actor, expiresAt: new Date(now.getTime() + HOUR) },
        include: details,
      });
      await this.notifications.record(tx, { recipientId: listing.ownerId, reservationId: b.id, kind: 'booked' });
      return view(b, actor);
    });
  }

  cancel(id: string, actor: string) {
    return this.withActive(id, actor, async (tx, b, now) => {
      const other = actor === b.borrowerId ? b.listing.ownerId : b.borrowerId;
      return view(await this.finish(tx, b, 'cancelled', now, [other], 'available'), actor);
    });
  }

  transfer(id: string, actor: string) {
    return this.withActive(id, actor, async (tx, b, now) => {
      if (actor !== b.listing.ownerId) throw new ForbiddenException('Дія доступна лише автору');
      return view(await this.finish(tx, b, 'transferred', now, [b.borrowerId], 'transferred'), actor);
    });
  }

  async withActive<T>(id: string, actor: string, run: (tx: Tx, b: Booking, now: Date) => Promise<T>) {
    return this.db.$transaction(async (tx) => {
      const b = await this.lockBooking(tx, id);
      if (actor !== b.borrowerId && actor !== b.listing.ownerId) {
        throw new NotFoundException('Бронювання не знайдено');
      }
      const now = new Date();
      if (b.status !== 'active' || b.expiresAt <= now || b.listing.status !== 'reserved') {
        throw new ConflictException('Бронювання вже не діє');
      }
      return run(tx, b, now);
    });
  }

  async cancelForClosedListing(tx: Tx, listingId: string) {
    const b = await this.active(tx, listingId);
    if (b) await this.finish(tx, b, 'cancelled', new Date(), [b.borrowerId]);
  }

  async expireDue(now = new Date()) {
    const due = await this.db.reservation.findMany({
      where: { status: 'active', expiresAt: { lte: now } },
      select: { id: true }, orderBy: { expiresAt: 'asc' }, take: 100,
    });
    for (const { id } of due) {
      await this.db.$transaction(async (tx) => {
        const b = await this.lockBooking(tx, id);
        if (b.status === 'active' && b.expiresAt <= now) {
          await this.finish(tx, b, 'expired', now, [b.borrowerId, b.listing.ownerId], 'available');
        }
      });
    }
  }

  async onApplicationBootstrap() {
    await this.expireDue();
    this.timer = setInterval(() => {
      if (this.pending) return;
      this.pending = this.expireDue()
        .catch((error: unknown) => this.logger.error('Не вдалося очистити бронювання', error))
        .finally(() => { this.pending = undefined; });
    }, 15_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.pending;
  }

  private active(tx: Tx, listingId: string) {
    return tx.reservation.findFirst({ where: { listingId, status: 'active' }, include: details });
  }

  private async lockListing(tx: Tx, id: string) {
    const [row] = await tx.$queryRaw<{ id: string; ownerId: string; status: ListingStatus }[]>
      `SELECT "id", "ownerId", "status" FROM "Listing" WHERE "id" = ${id} FOR UPDATE`;
    if (!row) throw new NotFoundException('Оголошення не знайдено');
    return row;
  }

  private async lockBooking(tx: Tx, id: string) {
    const row = await tx.reservation.findUnique({ where: { id }, select: { listingId: true } });
    if (!row) throw new NotFoundException('Бронювання не знайдено');
    await this.lockListing(tx, row.listingId);
    return tx.reservation.findUniqueOrThrow({ where: { id }, include: details });
  }

  private async finish(tx: Tx, b: Booking, status: End, now: Date, recipients: string[], listingStatus?: ListingStatus) {
    if (listingStatus) {
      await tx.listing.updateMany({
        where: { id: b.listingId, status: 'reserved' },
        data: { status: listingStatus, lastActivityAt: now },
      });
    }
    const updated = await tx.reservation.update({
      where: { id: b.id }, data: { status, closedAt: now }, include: details,
    });
    for (const recipientId of recipients) {
      await this.notifications.record(tx, { recipientId, reservationId: b.id, kind: status });
    }
    return updated;
  }
}
