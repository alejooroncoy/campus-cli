import '../styles/review-raffle-choice.css';
import {useEffect,useState} from 'react';
import {loadReviewRaffle,raffleConsentLabel,type RaffleCampaign} from '../lib/review-raffle';
export default function ReviewRaffleChoice({enabled,selected,onChange}:{enabled:boolean;selected:boolean;onChange:(campaign:RaffleCampaign|null)=>void}){
 const [campaign,setCampaign]=useState<RaffleCampaign|null>(null),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!enabled)return;let cancelled=false;setFailed(false);
  loadReviewRaffle().then(data=>{if(!cancelled){setCampaign(data);if(!data.active||!data.rounds.some(r=>r.accepting))onChange(null);}}).catch(()=>{if(!cancelled){setFailed(true);onChange(null);}});
  return()=>{cancelled=true;};
 },[enabled,attempt]);
 if(!enabled)return null;
 if(failed)return <p className="review-raffle-choice__help">No pudimos comprobar el sorteo. <button type="button" onClick={()=>setAttempt(n=>n+1)}>Reintentar</button></p>;
 if(!campaign?.active||!campaign.rounds.some(r=>r.accepting))return null;
 return <section className="review-raffle-choice" aria-label="Participar en el sorteo semanal">
  <strong>Esta reseña puede participar por S/15</strong>
  <p>Cada reseña nueva y distinta suma una oportunidad. Las críticas cuentan igual que las recomendaciones.</p>
  <label><input type="checkbox" checked={selected} onChange={e=>onChange(e.target.checked?campaign:null)}/><span>{raffleConsentLabel}</span></label>
  <p className="review-raffle-choice__help">Para participar: curso, ciclo y al menos 40 caracteres. Tu reseña indicará que se recogió en una campaña con sorteo. <a href="/sorteos/bases/" target="_blank" rel="noopener noreferrer">Leer bases (abre otra pestaña)</a>.</p>
 </section>;
}
