-- AlterTable
ALTER TABLE "vendor_documents" ADD COLUMN "idempotency_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "vendor_documents_vendor_idempotency_key_key" ON "vendor_documents"("vendor", "idempotency_key");
