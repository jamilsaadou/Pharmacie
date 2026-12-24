ALTER TABLE "Assurance" ADD COLUMN "jourArrete" INTEGER CHECK ("jourArrete" BETWEEN 1 AND 31);
