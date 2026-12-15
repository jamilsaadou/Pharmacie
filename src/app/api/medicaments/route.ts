import { assertSupportedInvoice } from '@/lib/invoice-scope';
import {loadCatalogue} from '@/lib/catalogue/server';
import {stockLock,addStockLot,expiryFloor} from '@/lib/stock-ledger';
import { apiError } from '@/lib/api-error';
import { requireUser } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// GET - Récupérer tous les médicaments
export async function GET() {
  try {
    await requireUser();
    const medicaments = await loadCatalogue();

    return NextResponse.json(medicaments);
  } catch (error) {
    if (error instanceof Error && ['SESSION_REQUIRED', 'ADMIN_REQUIRED'].includes(error.message)) return apiError(error);
    console.error('Erreur lors de la récupération des médicaments:', error);
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des médicaments' },
      { status: 500 }
    );
  }
}

// POST - Créer un nouveau médicament
export async function POST(request: NextRequest) {
  try {
    const user=await requireUser(false, 'stock');
    const body = await request.json();
    assertSupportedInvoice('FV',[{groupeTaxation:body.groupeTaxation||'B'}]);
    
    const quantite = Number(body.quantiteStock);
    const prix = Number(body.prix);
    if (!Number.isSafeInteger(quantite) || quantite < 0 || !Number.isSafeInteger(prix) || prix < 0) {
      return NextResponse.json({ error: 'Prix ou quantité invalide.' }, { status: 400 });
    }
    const numero = typeof body.numeroLot === 'string' ? body.numeroLot.trim() : '';
    const dateExpiration = new Date(body.dateExpiration);
    if (quantite > 0 && !numero) {
      return NextResponse.json({ error: 'Indiquez le numéro de lot du fabricant.' }, { status: 400 });
    }
    if (!body.dateExpiration || !Number.isFinite(dateExpiration.getTime()) || (quantite > 0 && dateExpiration < expiryFloor())) {
      return NextResponse.json({ error: 'Vérifiez la date de péremption du produit.' }, { status: 400 });
    }
    const medicament = await prisma.$transaction(async tx => {
      await stockLock(tx);
      const created = await tx.medicament.create({
        data: {
          nom: body.nom,
          description: body.description,
          prix,
          quantiteStock: 0,
          seuilAlerte: parseInt(body.seuilAlerte),
          dateExpiration,
          categorie: body.categorie,
          fournisseur: body.fournisseur,
          codeBarres: body.codeBarres || null,
          dosage: body.dosage || null,
          forme: body.forme,
          prescription: body.prescription || false,
          photo: body.photo || null,
          groupeTaxation: body.groupeTaxation || 'B', // Défaut: TVA 19%
        }
      });

      if (!quantite) return created;
      await addStockLot(tx, {
        medicamentId: created.id, quantite, dateExpiration, numero,
        statut: 'disponible', provenance: 'initial',
      }, user, 'Stock initial de la référence');
      return tx.medicament.findUniqueOrThrow({ where: { id: created.id } });
    });
    return NextResponse.json(medicament, { status: 201 });
  } catch (error) {
    if (error instanceof Error && ['SESSION_REQUIRED', 'ADMIN_REQUIRED'].includes(error.message)) return apiError(error);
    console.error('Erreur lors de la création du médicament:', error);
    return NextResponse.json(
      { error: 'Erreur lors de la création du médicament' },
      { status: 500 }
    );
  }
}
