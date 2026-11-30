import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const HOUR_MS = 60 * 60 * 1000;
const INACTIVITY_MS = 30 * 24 * HOUR_MS;

@Injectable()
export class ListingExpirationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ListingExpirationService.name);
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;

  constructor(private readonly prisma: PrismaService) {}

  async expireStale(now = new Date()): Promise<number> {
    const { count } = await this.prisma.listing.updateMany({
      where: {
        status: 'available',
        lastActivityAt: { lt: new Date(now.getTime() - INACTIVITY_MS) },
      },
      data: { status: 'expired' },
    });
    return count;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.expireStale();
    this.timer = setInterval(() => {
      if (this.pending) return;
      this.pending = this.expireStale()
        .then(() => undefined)
        .catch((error: unknown) => {
          this.logger.error('Не вдалося зняти застарілі оголошення', error);
        })
        .finally(() => { this.pending = undefined; });
    }, HOUR_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.pending;
  }
}
