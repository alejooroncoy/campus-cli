import {PROFESSOR_UNIVERSITIES} from '../lib/professor-universities.mjs';

export type ReviewUniversityChoice={id?:number|null;name:string;shortName?:string|null};
export const reviewUniversityNameKey=(name:string)=>name.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/\s+/g,' ').trim();
export function reviewUniversitySearchMatches(choice:ReviewUniversityChoice,query:string,exact=false):boolean{
  const name=reviewUniversityNameKey(choice.name),key=reviewUniversityNameKey(query);
  const known=PROFESSOR_UNIVERSITIES.find(university=>reviewUniversityNameKey(university.name)===name);
  // The live catalog can omit shortName. Initials help find any registered school;
  // known aliases also cover names such as UPC and Ulima. Selection remains explicit.
  const words=name.split(/[^\p{L}\p{N}]+/u);
  const initials=(omitArticles:boolean)=>words.filter(word=>word&&!['de','del','y','e',...(omitArticles?['la','las','los','el']:[])].includes(word)).map(word=>word[0]).join('');
  return [name,choice.shortName,known?.shortName,known?.slug,initials(false),initials(true)]
    .some(value=>typeof value==='string'&&Boolean(value)&&(exact?reviewUniversityNameKey(value)===key:reviewUniversityNameKey(value).includes(key)));
}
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
export function reviewProfessorMatchesUniversity(professor:{universitySlug:string},choice:ReviewUniversityChoice|null):boolean{
  const university=PROFESSOR_UNIVERSITIES.find(item=>item.slug===professor.universitySlug);
  return Boolean(choice&&university&&reviewUniversityMatches({name:university.name},choice));
}
