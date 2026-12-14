CREATE TABLE "FaturaFreteLote" (
  "id" TEXT NOT NULL, "hash" TEXT NOT NULL, "filename" TEXT NOT NULL,
  "actorId" TEXT NOT NULL, "warnings" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FaturaFreteLote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FaturaFreteLote_hash_key" ON "FaturaFreteLote"("hash");
CREATE TABLE "FaturaFreteDocumento" (
  "id" TEXT NOT NULL, "carrier" TEXT NOT NULL, "invoice" TEXT NOT NULL, "ctrc" TEXT NOT NULL,
  "emissionDate" DATE, "dueDate" DATE, "amountCents" INTEGER NOT NULL,
  "payload" JSONB NOT NULL, "version" INTEGER NOT NULL DEFAULT 1, "loteId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "FaturaFreteDocumento_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FaturaFreteDocumento_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "FaturaFreteLote"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FaturaFreteDocumento_amount_positive" CHECK ("amountCents" >= 0)
);
CREATE UNIQUE INDEX "FaturaFreteDocumento_carrier_ctrc_key" ON "FaturaFreteDocumento"("carrier", "ctrc");
CREATE INDEX "FaturaFreteDocumento_carrier_invoice_idx" ON "FaturaFreteDocumento"("carrier", "invoice");
CREATE INDEX "FaturaFreteDocumento_emissionDate_idx" ON "FaturaFreteDocumento"("emissionDate");
CREATE INDEX "FaturaFreteDocumento_dueDate_idx" ON "FaturaFreteDocumento"("dueDate");
CREATE INDEX "FaturaFreteDocumento_loteId_idx" ON "FaturaFreteDocumento"("loteId");
CREATE TABLE "FaturaFreteRevisao" (
  "id" TEXT NOT NULL, "documentoId" TEXT NOT NULL, "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL, "justification" TEXT NOT NULL, "before" JSONB NOT NULL, "after" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FaturaFreteRevisao_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FaturaFreteRevisao_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "FaturaFreteDocumento"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "FaturaFreteRevisao_documentoId_createdAt_idx" ON "FaturaFreteRevisao"("documentoId", "createdAt");
