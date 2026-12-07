export type RaffleRound={id:string;opensAt:string;closesAt:string;drawsAt:string;prizeCents:number;validEntries:number;accepting:boolean;result:null|{drawnAt:string;participantCount:number;manifestSha256:string;winnerTicket:string|null;paymentStatus:'pending'|'paid'|'no_entries';paidAt:string|null}};
export type RaffleUniversity={id:number;slug:string;name:string;shortName:string|null};
export type RaffleCampaign={slug:string;rulesVersion:string;active:boolean;timeZone:string;universities:RaffleUniversity[];rounds:RaffleRound[]};
export async function loadReviewRaffle():Promise<RaffleCampaign>{
 const response=await fetch('/api/app/review-raffle/',{cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('No pudimos comprobar el sorteo. Vuelve a intentarlo.');
 const data=await response.json();
 if(data.slug!=='resenas-2026'||!['2026-12-07','2026-12-07.2'].includes(data.rulesVersion)||typeof data.active!=='boolean'||!Array.isArray(data.rounds)||data.rounds.length!==4)throw Error('No pudimos comprobar las bases vigentes.');
 if(!Array.isArray(data.universities)||data.universities.length!==5||new Set(data.universities.map((u:RaffleUniversity)=>u.slug)).size!==5||data.universities.some((u:RaffleUniversity)=>!Number.isSafeInteger(u.id)||!['upc','upn','ulima','palermo','ucv'].includes(u.slug)))throw Error('No pudimos comprobar las universidades del sorteo.');
 for(const r of data.rounds)if(!/^resenas-2026-[1-4]$/.test(r.id)||!Number.isFinite(Date.parse(r.closesAt))||!Number.isFinite(Date.parse(r.drawsAt))||r.prizeCents!==1500||typeof r.accepting!=='boolean'||!Number.isSafeInteger(r.validEntries)||r.validEntries<0)throw Error('No pudimos comprobar los datos del sorteo.');
 return {...data,rulesVersion:'2026-12-07.2'};
}
export const raffleConsent=(campaign:RaffleCampaign)=>({rulesVersion:campaign.rulesVersion,experienceConfirmed:true,eligibilityConfirmed:true});
export const raffleReviewComplete=(text:string,course:boolean,term:string)=>text.trim().length>=40&&course&&/^20\d{2}-[0123]$/.test(term);
export const raffleRequirement='Para participar, indica el curso, el ciclo y una experiencia propia de al menos 40 caracteres.';
export const raffleConsentLabel='Quiero participar. Declaro que llevé este curso, tengo 18 años o más, resido en Perú y acepto las bases del sorteo.';
