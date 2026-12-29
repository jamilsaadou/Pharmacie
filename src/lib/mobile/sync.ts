import {getStampDutyConfig} from '@/lib/stampDutyConfig';
import { operational } from '@/lib/operational-data';
import {prisma} from '@/lib/prisma';
import {mobileStamp} from '@/utils/stampDuty';
import {expiryFloor,summarizeLots} from '@/lib/stock-ledger';
import {digest} from './auth';
import {canonical} from './validation';

export async function pricing() {
  const stamp={...mobileStamp,...await getStampDutyConfig()};
  const config=await prisma.configurationESECeF.findFirst({where:{actif:true},select:{
      id:true,nomEtablissement:true,environnement:true,modePrix:true,catalogueFiscal:true,nim:true
    }});
  const taxes=(config?.catalogueFiscal as {taxes?:Record<string,number>}|null)?.taxes;
  const rates=Object.fromEntries(['a','b','l'].map(k=>[k,Number(taxes?.[k]??0)]));
  const info={discounts:true,name:config?.nomEtablissement,environment:config?.environnement,mode:config?.modePrix,stamp,rates,ready:!!taxes};
  return {...info,revision:digest(canonical([config?.id,config?.nim,info]))};
}

export function version(p:{prix:number;nom:string;groupeTaxation:string;conditionnements:{id:string;actif:boolean;nom:string;facteur:number;prixVente:number}[]}) {
  const packs=p.conditionnements.filter(c=>c.actif).map(c=>[c.id,c.nom,c.facteur,c.prixVente]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
  return digest(canonical([p.nom,p.prix,p.groupeTaxation,packs]));
}

export async function snapshot() {
  const [fiscal,products]=await Promise.all([pricing(),prisma.medicament.findMany({
    where:{...operational,groupeTaxation:{in:['A','B']}},
    orderBy:[{nom:'asc'},{id:'asc'}],
    select:{id:true,nom:true,prix:true,categorie:true,codeBarres:true,dosage:true,forme:true,prescription:true,groupeTaxation:true,seuilAlerte:true,
      conditionnements:{where:{actif:true},select:{id:true,nom:true,actif:true,facteur:true,prixVente:true,codeBarres:true}},
      lots:{where:{OR:[{quantite:{gt:0}},{quantiteReservee:{gt:0}}]},select:{dateExpiration:true,quantite:true,quantiteReservee:true,statut:true}}
    }
  })]);
  const floor=expiryFloor();
  return {updatedAt:new Date(),fiscal,products:products.map(({lots,...product})=>({
    ...product,revision:version(product),stock:summarizeLots(lots,floor),
    batches:lots.filter(l=>l.statut==='disponible'&&l.quantite>0&&l.dateExpiration>=floor)
      .map(l=>({until:new Date(l.dateExpiration.getTime()+3600000).toISOString().slice(0,10),qty:l.quantite}))
  }))};
}
