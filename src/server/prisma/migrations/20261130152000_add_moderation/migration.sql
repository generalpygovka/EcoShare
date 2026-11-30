-- CreateEnum
CREATE TYPE "ComplaintReason" AS ENUM ('spam', 'prohibited_content', 'misleading_listing', 'other');

-- CreateEnum
CREATE TYPE "ComplaintStatus" AS ENUM ('pending', 'resolved', 'dismissed');

-- CreateEnum
CREATE TYPE "ModerationActionKind" AS ENUM ('hide_listing', 'dismiss_complaint', 'block_user');

-- CreateTable
CREATE TABLE "Complaint" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" "ComplaintReason" NOT NULL,
    "comment" VARCHAR(500) NOT NULL,
    "status" "ComplaintStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModerationAction" (
    "id" TEXT NOT NULL,
    "moderatorId" TEXT NOT NULL,
    "action" "ModerationActionKind" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "complaintId" TEXT,
    "targetListingId" TEXT,
    "targetUserId" TEXT,
    "blockedUntil" TIMESTAMP(3),

    CONSTRAINT "ModerationAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Complaint_status_createdAt_id_idx" ON "Complaint"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Complaint_listingId_idx" ON "Complaint"("listingId");

-- CreateIndex
CREATE INDEX "Complaint_reporterId_idx" ON "Complaint"("reporterId");

-- CreateIndex
CREATE UNIQUE INDEX "ModerationAction_complaintId_key" ON "ModerationAction"("complaintId");

-- CreateIndex
CREATE INDEX "ModerationAction_createdAt_id_idx" ON "ModerationAction"("createdAt", "id");

-- CreateIndex
CREATE INDEX "ModerationAction_moderatorId_idx" ON "ModerationAction"("moderatorId");

-- CreateIndex
CREATE INDEX "ModerationAction_targetListingId_idx" ON "ModerationAction"("targetListingId");

-- CreateIndex
CREATE INDEX "ModerationAction_targetUserId_idx" ON "ModerationAction"("targetUserId");

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_moderatorId_fkey" FOREIGN KEY ("moderatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_complaintId_fkey" FOREIGN KEY ("complaintId") REFERENCES "Complaint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_targetListingId_fkey" FOREIGN KEY ("targetListingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Complaint" ADD CONSTRAINT "Complaint_comment_not_blank"
    CHECK (length(btrim("comment")) > 0);

ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_reason_not_blank"
    CHECK (length(btrim("reason")) > 0);

ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_target_matches_action"
    CHECK (
        (
            "action" IN ('hide_listing', 'dismiss_complaint')
            AND "complaintId" IS NOT NULL AND "targetListingId" IS NOT NULL
            AND "targetUserId" IS NULL AND "blockedUntil" IS NULL
        ) OR (
            "action" = 'block_user'
            AND "complaintId" IS NULL AND "targetListingId" IS NULL
            AND "targetUserId" IS NOT NULL AND "blockedUntil" IS NOT NULL
            AND "blockedUntil" > "createdAt"
        )
    );
