// Selectores estilo jQuery sobre el HTML ya generado, para las pruebas y el colector.
// Antes era cheerio, que arrastra una versión de domutils con avisos sin arreglo compatible.
import {JSDOM} from 'jsdom';
import {jQueryFactory} from 'jquery/factory';

// jsdom no ejecuta los scripts del documento ni descarga sus recursos.
export function load(markup,{xml=false}={}){
  return jQueryFactory(new JSDOM(markup,xml?{contentType:'text/xml'}:{}).window);
}
