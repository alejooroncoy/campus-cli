// Existing canonical profiles selected for editorial discovery. No scores or
// teaching assignments are stored here; those always come from profile data.
export const discoveryProfessors = Object.freeze([
  {slug:'johann-cristian-berny-perez-rojas',name:'Johann Cristian Berny Pérez Rojas'},
  {slug:'rossana-ravines-espinoza',name:'Rossana Ravines Espinoza'},
  {slug:'jose-aaron-villa-longa',name:'José Aaron Villa Longa'},
  {slug:'jose-luis-lovon-alvarez',name:'José Luis Lovón Álvarez'},
  {slug:'henry-antonio-mendoza-puerta',name:'Henry Antonio Mendoza Puerta'},
  {slug:'walter-juan-requejo-chaname',name:'Walter Juan Requejo Chaname'},
  {slug:'salazar-ruiz-kevin-edgar',name:'Kevin Edgar Salazar Ruiz'},
  {slug:'rodolfo-pacco-palomino',name:'Rodolfo Pacco Palomino'},
  {slug:'peter-jonathan-montalvo-garcia',name:'Peter Jonathan Montalvo García'},
  {slug:'carlos-grajeda',name:'Carlos Grajeda'},
  {slug:'john-edward-arias-orihuela',name:'John Edward Arias Orihuela'},
  {slug:'luis-alberto-raymundo-chacaltana',name:'Luis Alberto Raymundo Chacaltana'},
  {slug:'elio-jefferrson-navarrete-vilca',name:'Elio Jefferrson Navarrete Vilca'},
  {slug:'juan-carlos-morales-arevalo',name:'Juan Carlos Morales Arévalo'},
  {slug:'jaime-terrones',name:'Jaime Terrones'},
  {slug:'frias-ureta',name:'Frías Ureta'},
].map(Object.freeze));

export const hasDiscoveryProfile = slug => discoveryProfessors.some(professor=>professor.slug===slug);
