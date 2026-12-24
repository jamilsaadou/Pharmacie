-- DropIndex
DROP INDEX "Assure_numeroPolice_key";

-- AlterTable
ALTER TABLE "Assurance" ADD COLUMN     "bonObligatoire" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "convention" TEXT,
ADD COLUMN     "delai" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "exclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "ordonnanceObligatoire" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "plafond" INTEGER,
ADD COLUMN     "tiersPayant" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Assure" ADD COLUMN     "matricule" TEXT,
ADD COLUMN     "titulaire" TEXT;

-- AlterTable
ALTER TABLE "DossierRemboursement" ADD COLUMN     "echeance" TIMESTAMP(3),
ADD COLUMN     "transmisLe" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CouvertureVente" (
    "venteId" TEXT NOT NULL,
    "assureId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "part" INTEGER NOT NULL,
    "taux" DOUBLE PRECISION NOT NULL,
    "delai" INTEGER NOT NULL,
    "bon" TEXT,
    "ordonnance" TEXT,
    "origine" TEXT,
    "details" JSONB NOT NULL,
    "finalisee" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CouvertureVente_pkey" PRIMARY KEY ("venteId")
);

-- CreateTable
CREATE TABLE "MouvementAssurance" (
    "id" TEXT NOT NULL,
    "dossierId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "auteur" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "montant" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,

    CONSTRAINT "MouvementAssurance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PieceAssurance" (
    "id" TEXT NOT NULL,
    "dossierId" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mime" TEXT NOT NULL,
    "contenu" BYTEA NOT NULL,

    CONSTRAINT "PieceAssurance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CouvertureVente_origine_idx" ON "CouvertureVente"("origine");

-- CreateIndex
CREATE UNIQUE INDEX "MouvementAssurance_dossierId_reference_key" ON "MouvementAssurance"("dossierId", "reference");

-- CreateIndex
CREATE INDEX "PieceAssurance_dossierId_idx" ON "PieceAssurance"("dossierId");

-- CreateIndex
CREATE UNIQUE INDEX "Assure_assuranceId_numeroPolice_clientId_key" ON "Assure"("assuranceId", "numeroPolice", "clientId");

-- AddForeignKey
ALTER TABLE "CouvertureVente" ADD CONSTRAINT "CouvertureVente_venteId_fkey" FOREIGN KEY ("venteId") REFERENCES "Vente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouvertureVente" ADD CONSTRAINT "CouvertureVente_assureId_fkey" FOREIGN KEY ("assureId") REFERENCES "Assure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementAssurance" ADD CONSTRAINT "MouvementAssurance_dossierId_fkey" FOREIGN KEY ("dossierId") REFERENCES "DossierRemboursement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceAssurance" ADD CONSTRAINT "PieceAssurance_dossierId_fkey" FOREIGN KEY ("dossierId") REFERENCES "DossierRemboursement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
