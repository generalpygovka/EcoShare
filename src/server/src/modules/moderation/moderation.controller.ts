
import {
    BadRequestException, Body, ConflictException, Controller, ForbiddenException,
    Get, Header, HttpCode, NotFoundException, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { ComplaintReason } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { requireRole } from '../auth-users/require-role';
import { SessionGuard, type AuthRequest } from '../auth-users/session.guard';
import { ReservationsService } from '../reservations/reservations.service';
import { requiredText } from './moderation-input';

@Controller()
@UseGuards(SessionGuard)
export class ModerationController {
    constructor(
        private readonly db: PrismaService,
        private readonly reservations: ReservationsService,
    ) {}

    @Post('listings/:id/complaints')
    async report(
        @Req() req: AuthRequest,
        @Param('id') id: string,
        @Body() body: { reason?: unknown; comment?: unknown } | undefined,
    ) {
        const reason = body?.reason;
        if (typeof reason !== 'string' ||
            !Object.values(ComplaintReason).includes(reason as ComplaintReason)) {
            throw new BadRequestException('Оберіть причину скарги');
        }
        const comment = requiredText(body?.comment, 'Коментар');
        const listing = await this.db.listing.findUnique({
            where: { id }, select: { ownerId: true, status: true },
        });

        if (!listing || (listing.status !== 'available' && listing.status !== 'reserved')) {
            throw new NotFoundException('Оголошення не знайдено');
        }
        if (listing.ownerId === req.auth.userId) {
            throw new ForbiddenException('Не можна скаржитися на власне оголошення');
        }

        return this.db.complaint.create({
            data: { listingId: id, reporterId: req.auth.userId, reason: reason as ComplaintReason, comment },
            select: { id: true, status: true },
        });
    }

    @Get('moderation/complaints')
    @Header('Cache-Control', 'private, no-store')
    async queue(@Req() req: AuthRequest) {
        requireRole(req, 'moderator');
        const rows = await this.db.complaint.findMany({
            where: { status: 'pending' },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 50,
            select: {
                id: true, listingId: true, reason: true, comment: true, status: true, createdAt: true,
                listing: { select: { title: true, status: true, ownerId: true } },
            },
        });

        return rows.map(({ listing, ...row }) => ({
            ...row, listingTitle: listing.title, listingStatus: listing.status, ownerId: listing.ownerId,
        }));
    }

    @Post('moderation/complaints/:id/decision')
    @HttpCode(200)
    async decide(
        @Req() req: AuthRequest,
        @Param('id') id: string,
        @Body() body: { action?: unknown; reason?: unknown } | undefined,
    ) {
        requireRole(req, 'moderator');

        const action = body?.action;
        if (action !== 'hide_listing' && action !== 'dismiss_complaint') {
            throw new BadRequestException('Невідоме рішення');
        }
        const reason = requiredText(body?.reason, 'Причина рішення');
        const status = action === 'hide_listing' ? 'resolved' : 'dismissed';

        return this.db.$transaction(async (tx) => {
            const complaint = await tx.complaint.findUnique({
                where: { id }, select: { listingId: true },
            });
            if (!complaint) throw new NotFoundException('Скаргу не знайдено');

            const decision = await tx.complaint.updateMany({
                where: { id, status: 'pending' }, data: { status },
            });
            if (!decision.count) throw new ConflictException('Скаргу вже розглянуто');

            if (action === 'hide_listing') {
                const listing = await tx.listing.updateMany({
                    where: { id: complaint.listingId, status: { in: ['available', 'reserved'] } },
                    data: { status: 'hidden' },
                });
                if (!listing.count) throw new ConflictException('Оголошення вже недоступне');

                await this.reservations.cancelForClosedListing(tx, complaint.listingId);
            }

            await tx.moderationAction.create({
                data: {
                    moderatorId: req.auth.userId, action, reason,
                    complaintId: id, targetListingId: complaint.listingId,
                },
            });

            return { id, status };
        });
    }

    @Get('moderation/actions')
    @Header('Cache-Control', 'private, no-store')
    actions(@Req() req: AuthRequest) {
        requireRole(req, 'moderator');
        return this.db.moderationAction.findMany({
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 50,
        });
    }
}

