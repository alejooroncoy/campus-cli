export type ReviewUniversityChoice={id?:number|null;name:string;shortName?:string|null};
export const reviewUniversityNameKey=(name:string)=>name.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/\s+/g,' ').trim();
export function validReviewUniversityChoice(value:unknown):value is ReviewUniversityChoice{
  if(!value||typeof value!=='object')return false;
  const choice=value as ReviewUniversityChoice;
  if(choice.id!=null&&(!Number.isSafeInteger(choice.id)||choice.id<1||choice.id>2147483647))return false;
  if(typeof choice.name!=='string')return false;
  const name=choice.name.trim().replace(/\s+/g,' ');
  return name.length>=2&&name.length<=160&&/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'’()&/-]+$/u.test(name);
}
export function reviewUniversityMatches(choice:ReviewUniversityChoice,profile:{id?:number|null;name?:string}|null|undefined):boolean{
  if(!profile)return false;
  if(choice.id!=null)return choice.id===profile.id;
  return typeof profile.name==='string'&&reviewUniversityNameKey(choice.name)===reviewUniversityNameKey(profile.name);
}
