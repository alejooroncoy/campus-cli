// Reglas de notas por universidad. Cada dato sale del reglamento oficial enlazado en `sources`:
// si un reglamento no confirma la nota mínima y el redondeo, la universidad no entra aquí. Si no publica la fórmula
// de la ponderación por créditos, la página lo dice en `caution`.
export type CreditCourse = { name: string; grade: number; credits: number };
export type WeightedPart = { name: string; grade: number; weight: number };
export type AverageUniversity = {
  slug: string;
  shortName: string;
  name: string;
  /** Con artículo, para usarlo dentro de una frase. */
  label: string;
  /** Reemplaza el título de la página cuando el nombre corto no es el que se busca. */
  seoTitle?: string;
  /** Escala de notas; sin este dato es la peruana, de 0 a 20. */
  scale?: '0-5';
  country?: string;
  passing: number;
  /** Desde qué nota del curso se aprueba al redondear. */
  roundsFrom: number;
  /** A qué paso redondea el reglamento cada evaluación: 1 es a enteros y 0.1, a décimas. */
  roundsEachGrade?: number;
  hint: string;
  description: string;
  /** Campus puede leer sus notas en Blackboard. */
  blackboard: boolean;
  sources: { url: string; title: string; version: string }[];
  /** Aviso cuando la fuente es antigua o cada facultad puede tener otra regla. */
  caution?: string;
  rules: { label: string; value: string; article: string }[];
  credits: { title: string; intro: string; caption: string; courses: CreditCourse[]; note: string };
  needed: { parts: WeightedPart[]; note: string };
  faqs: { question: string; answer: string }[];
};

export const averageUniversities: AverageUniversity[] = [
  {
    slug: 'utp', shortName: 'UTP', name: 'Universidad Tecnológica del Perú', label: 'la UTP',
    passing: 12, roundsFrom: 11.5, blackboard: false,
    hint: 'En la UTP es 12. El 11,5 ya sube a 12.',
    description: 'Calcula tu promedio ponderado de la UTP con tus notas y créditos. Se aprueba con 12, el medio punto sube y un curso con cero también cuenta. Gratis y sin registrarte.',
    sources: [{
      url: 'https://www.utp.edu.pe/web/sites/default/files/2026-09/REC-RG005_Reglamento_de_Estudios_de_Pregrado_v17-PT.pdf',
      title: 'Reglamento de Estudios de Pregrado de la UTP', version: 'versión 17, aprobada el 24 de setiembre de 2026',
    }],
    rules: [
      { label: 'Nota mínima para aprobar', value: '12 sobre 20', article: 'Artículo 50' },
      { label: 'Redondeo', value: 'Las notas son enteras: el medio punto o más sube al entero siguiente', article: 'Artículo 50' },
      { label: 'Promedio ponderado', value: 'Nota × créditos, entre los créditos matriculados, en centésimas', article: 'Artículo 8' },
      { label: 'Cursos con retiro formal', value: 'No cuentan', article: 'Artículo 8' },
      { label: 'Cursos con cero', value: 'Sí cuentan, también el cero anulado (0A)', article: 'Artículos 8 y 56' },
    ],
    credits: {
      title: 'Un curso con cero pesa en tu promedio.',
      intro: 'La UTP divide entre todos los créditos en que estuviste matriculado. Solo salen de la cuenta los cursos en que formalizaste el retiro.',
      caption: 'Ejemplo ilustrativo: un curso abandonado sin retiro formal',
      courses: [{ name: 'Matemática', grade: 14, credits: 4 }, { name: 'Comunicación', grade: 15, credits: 3 }, { name: 'Estadística, sin retiro formal', grade: 0, credits: 3 }],
      note: 'Con el retiro formalizado, Estadística no entraría en la cuenta y el promedio sería 101 ÷ 7 = 14,43.',
    },
    needed: {
      parts: [{ name: 'Prácticas', grade: 12, weight: 40 }, { name: 'Parcial', grade: 9, weight: 20 }],
      note: 'Los pesos cambian en cada curso: usa los de tu sílabo.',
    },
    faqs: [
      { question: '¿Con cuánto se aprueba un curso en la UTP?', answer: 'Con 12 sobre 20. Como el medio punto o más sube al entero siguiente, un resultado final de 11,5 queda en 12. Lo indica el artículo 50 del Reglamento de Estudios de Pregrado.' },
      { question: '¿Un curso con cero baja mi promedio ponderado en la UTP?', answer: 'Sí. El artículo 8 incluye los cursos con nota cero y solo excluye aquellos en que formalizaste el retiro. El cero anulado (0A) por una falta contra la probidad también entra en el cálculo, según el artículo 56.' },
      { question: '¿Para qué usa la UTP el promedio ponderado del ciclo?', answer: 'Determina tu orden de mérito dentro del programa y si perteneces al décimo, quinto o tercio superior, según el artículo 8. El promedio acumulado se calcula igual, pero con todos tus estudios en la universidad.' },
      { question: '¿Qué pasa si falto al examen final en la UTP?', answer: 'Puedes rendir un único examen de rezagado por asignatura, previa solicitud y pago. Su nota reemplaza la del examen final que no rendiste (artículo 55). Para saber cuánto necesitas, usa el mismo peso del examen final.' },
    ],
  },
  {
    slug: 'upn', shortName: 'UPN', name: 'Universidad Privada del Norte', label: 'la UPN',
    passing: 12, roundsFrom: 11.5, blackboard: true,
    hint: 'En la UPN es 12. El 11,5 ya sube a 12.',
    description: 'Calcula tu promedio ponderado semestral (PPS) o histórico (PPH) de la UPN con tus notas y créditos. Se aprueba con 12 y la nota del curso va sin decimales. Gratis y sin registrarte.',
    sources: [{
      url: 'https://www.upn.edu.pe/hubfs/institucionales/transparencia/documentos/reglamento-de-estudios-de-pregrado.pdf',
      title: 'Reglamento de Estudios de Pregrado de la UPN', version: 'versión 30, publicada el 18 de agosto de 2026',
    }],
    rules: [
      { label: 'Nota mínima para aprobar', value: '12 sobre 20', article: 'Artículo 28 a' },
      { label: 'Redondeo', value: 'Las notas se registran sin decimales: desde 0,5 suben', article: 'Artículos 28 b y 29 d' },
      { label: 'Promedio semestral (PPS)', value: 'Nota final × créditos, entre el total de créditos, en centésimas', article: 'Artículo 32 b' },
      { label: 'Promedio histórico (PPH)', value: 'Igual que el PPS, con todos tus cursos desde la primera matrícula', article: 'Artículo 32 c' },
      { label: 'Cursos con retiro', value: 'No cuentan en el PPS ni en el PPH', article: 'Artículo 32 b y c' },
    ],
    credits: {
      title: 'Primero se redondea cada curso, después el ciclo.',
      intro: 'Tu promedio final de curso (PFC) queda en un número entero. El PPS usa ese entero, no la nota con decimales.',
      caption: 'Ejemplo ilustrativo: cursos que cerraron en 11,6, 14,4 y 16,5',
      courses: [{ name: 'Curso A (de 11,6 a 12)', grade: 12, credits: 4 }, { name: 'Curso B (de 14,4 a 14)', grade: 14, credits: 3 }, { name: 'Curso C (de 16,5 a 17)', grade: 17, credits: 3 }],
      note: 'Si usaras las notas con decimales obtendrías 13,91, que no es tu PPS. Ingresa las notas finales ya redondeadas.',
    },
    needed: {
      parts: [{ name: 'Evaluaciones continuas', grade: 13, weight: 30 }, { name: 'Evaluación parcial', grade: 10, weight: 30 }],
      note: 'El peso de las evaluaciones continuas, la parcial y la final está en el sílabo de cada curso (artículo 32 a).',
    },
    faqs: [
      { question: '¿Cuál es la nota mínima para aprobar en la UPN?', answer: 'En pregrado es 12 sobre 20, según el artículo 28. La nota del curso se registra sin decimales: desde 11,5 sube a 12 y por debajo de 11,5 queda en 11.' },
      { question: '¿Qué diferencia hay entre PFC, PPS y PPH en la UPN?', answer: 'El PFC es la nota final de un curso. El PPS es el promedio de tu semestre ponderado por créditos. El PPH hace la misma cuenta con todos los cursos en que te matriculaste desde que ingresaste. Los define el artículo 32.' },
      { question: '¿Qué promedio define el tercio o quinto superior en la UPN?', answer: 'El promedio ponderado histórico (PPH), según el artículo 33. Para calcularlo, agrega los cursos de todos tus semestres en la calculadora, no solo los del último.' },
      { question: '¿Los cursos convalidados suben o bajan mi promedio en la UPN?', answer: 'No. Aparecen con nota 12 en tus documentos, pero esa nota no se toma en cuenta para calcular los promedios (artículo 57 c). No los agregues a la calculadora.' },
    ],
  },
  {
    slug: 'cientifica', shortName: 'Científica del Sur', name: 'Universidad Científica del Sur', label: 'la Científica',
    passing: 13, roundsFrom: 12.5, blackboard: false,
    hint: 'En la Científica es 13. El 12,5 ya sube a 13.',
    description: 'Calcula tu promedio ponderado de la Universidad Científica del Sur con tus notas y créditos. Se aprueba con 13 y el promedio lleva dos decimales. Gratis y sin registrarte.',
    sources: [{
      url: 'https://www.cientifica.edu.pe/wp-content/uploads/2026/04/REGLAMENTO-DE-ESTUDIOS-DE-PREGRADO-02.06.2025-acta.pdf',
      title: 'Reglamento de Estudios de Pregrado de la Universidad Científica del Sur', version: 'actualizado en junio de 2025',
    }],
    rules: [
      { label: 'Nota mínima para aprobar', value: '13 sobre 20', article: 'Artículo 56' },
      { label: 'Redondeo de la nota del curso', value: 'Siempre es un entero: desde 0,50 sube', article: 'Artículo 57' },
      { label: 'Promedio ponderado semestral', value: 'Nota final × créditos, entre los créditos cursados, con dos decimales y sin redondear', article: 'Artículo 59' },
      { label: 'Promedio ponderado acumulativo', value: 'Cada promedio semestral × los créditos de ese semestre, entre todos los créditos llevados', article: 'Artículo 60' },
      { label: 'Cursos con cero y con retiro', value: 'El cero cuenta; el retiro no', article: 'Artículo 59' },
    ],
    credits: {
      title: 'Del promedio semestral al acumulativo.',
      intro: 'Primero calculas el semestre con las notas finales de tus cursos. Después cada semestre pesa según los créditos que llevaste.',
      caption: 'Ejemplo ilustrativo de un semestre de 12 créditos',
      courses: [{ name: 'Biología', grade: 13, credits: 5 }, { name: 'Química', grade: 16, credits: 4 }, { name: 'Redacción', grade: 15, credits: 3 }],
      note: 'Si en el semestre siguiente sacas 16,00 con 18 créditos, tu acumulativo es (14,50 × 12 + 16,00 × 18) ÷ 30 = 15,40. En la calculadora, pon cada semestre como si fuera un curso.',
    },
    needed: {
      parts: [{ name: 'Evaluación continua', grade: 13, weight: 30 }, { name: 'Examen parcial', grade: 12, weight: 20 }],
      note: 'Una evaluación que no rindes vale cero (artículo 56). Revisa los pesos en tu sílabo.',
    },
    faqs: [
      { question: '¿Cuál es la nota aprobatoria en la Universidad Científica del Sur?', answer: 'Es 13 sobre 20 para todas las asignaturas de pregrado, según el artículo 56. El promedio final de un curso se redondea al entero, así que 12,50 ya queda en 13 (artículo 57).' },
      { question: '¿Se redondea el promedio ponderado en la Científica?', answer: 'No. Los artículos 59 y 60 indican que se expresa con dos decimales y no se puede redondear. La calculadora muestra el segundo decimal aproximado, así que tu promedio oficial puede salir una centésima menor.' },
      { question: '¿Los cursos de verano cuentan en el promedio acumulativo?', answer: 'Sí. El artículo 60 considera los cursos llevados desde el primer ciclo e incluye los de verano. El promedio se calcula por cada carrera profesional.' },
      { question: '¿Los cursos de nivelación entran en el promedio?', answer: 'No. Matemática Nivelación y Lengua y Comunicación Nivelación aparecen en tu historial, pero no suman créditos ni forman parte del promedio ponderado (artículo 32).' },
    ],
  },
  {
    slug: 'continental', shortName: 'Continental', name: 'Universidad Continental', label: 'la Continental',
    passing: 10.5, roundsFrom: 10.5, blackboard: false,
    hint: 'En la Continental es 10,50, que se redondea a 11.',
    description: 'Calcula tu promedio ponderado de la Universidad Continental con tus notas y créditos. Se aprueba con 10,50 y en el acumulado vale la última nota de cada curso. Gratis y sin registrarte.',
    sources: [{
      url: 'https://ucontinental.edu.pe/documentos/informacion_institucional/reglamento-academico.pdf',
      title: 'Reglamento Académico 2026 de la Universidad Continental', version: 'con modificaciones hasta el 30 de octubre de 2026',
    }],
    rules: [
      { label: 'Nota mínima para aprobar', value: '10,50 sobre 20', article: 'Artículo 81' },
      { label: 'Redondeo del promedio final', value: 'Desde 0,50 sube al entero siguiente: 10,50 queda en 11', article: 'Artículo 81' },
      { label: 'Promedio del periodo', value: 'Promedio final × créditos, entre el total de créditos, con aproximación centesimal', article: 'Artículo 91' },
      { label: 'Promedio acumulado', value: 'Cuenta la última nota obtenida en cada asignatura', article: 'Artículo 92 a' },
      { label: 'Cursos con retiro formal', value: 'No cuentan en el acumulado', article: 'Artículo 92 c' },
    ],
    credits: {
      title: 'Si repites un curso, vale la última nota.',
      intro: 'En el promedio acumulado, la Continental toma la última nota de cada asignatura, sea aprobada o desaprobada. La anterior deja de contar.',
      caption: 'Ejemplo ilustrativo: Cálculo se desaprobó con 9 y se repitió con 14',
      courses: [{ name: 'Cálculo, segunda vez', grade: 14, credits: 4 }, { name: 'Comunicación', grade: 16, credits: 3 }, { name: 'Economía', grade: 12, credits: 3 }],
      note: 'Con el 9 de la primera vez, el acumulado era 120 ÷ 10 = 12,00. Agrega cada asignatura una sola vez, con su última nota.',
    },
    needed: {
      parts: [{ name: 'Consolidado 1', grade: 11, weight: 20 }, { name: 'Evaluación parcial', grade: 8, weight: 20 }, { name: 'Consolidado 2', grade: 12, weight: 20 }],
      note: 'El 10,50 ya incluye el redondeo a 11, así que no restes otro medio punto. Los pesos están en tu sílabo.',
    },
    faqs: [
      { question: '¿Se aprueba con 10,5 o con 11 en la Universidad Continental?', answer: 'Con 10,50. El artículo 81 fija esa calificación mínima y el promedio final se redondea al entero siguiente desde 0,50, por eso 10,50 aparece como 11.' },
      { question: '¿Qué nota cuenta si repetí un curso en la Continental?', answer: 'La última que obtuviste, aprobada o desaprobada. Es la regla del artículo 92 para el promedio ponderado acumulado.' },
      { question: '¿Qué es el riesgo académico en la Continental?', answer: 'El artículo 52 considera en riesgo a quien desaprueba una o más asignaturas en un periodo y también menciona un promedio ponderado menor a 10,50. En ese caso participas en los programas de la Oficina de Acompañamiento Integral.' },
      { question: '¿Cuentan las notas de convalidación y movilidad?', answer: 'Sí. Los artículos 91 y 92 las consideran en el promedio ponderado, después de convertirlas a la escala de 0 a 20 cuando haga falta.' },
    ],
  },
  {
    slug: 'usil', shortName: 'USIL', name: 'Universidad San Ignacio de Loyola', label: 'la USIL',
    passing: 11, roundsFrom: 10.5, roundsEachGrade: 1, blackboard: false,
    hint: 'En la USIL es 11. El 10,5 ya sube a 11.',
    description: 'Calcula tu promedio ponderado del periodo (PPP) o acumulado (PPA) de la USIL con tus notas y créditos. Se aprueba con 11 y los desaprobados cuentan. Gratis y sin registrarte.',
    sources: [{
      url: 'https://files.usil.edu.pe/wp-content/uploads/2025/08/Reglamento-de-Estudios-Pregrado-Regular-Agosto-2025.pdf',
      title: 'Reglamento de Estudios de Pregrado Regular de la USIL', version: 'actualizado el 30 de julio de 2025',
    }],
    rules: [
      { label: 'Nota mínima para aprobar', value: '11 sobre 20', article: 'Artículo 15' },
      { label: 'Redondeo', value: 'Cada evaluación, cada rubro y la nota final son enteros: desde 0,5 suben', article: 'Artículo 15' },
      { label: 'Promedio del periodo (PPP)', value: 'Nota final × créditos, entre los créditos cursados, con dos decimales', article: 'Artículo 17' },
      { label: 'Promedio acumulado (PPA)', value: 'La misma cuenta con todos tus cursos, incluidos los desaprobados y los de verano', article: 'Artículo 16' },
      { label: 'Cursos con retiro', value: 'No generan créditos cursados', article: 'Artículo 18' },
    ],
    credits: {
      title: 'El periodo también se puede desaprobar.',
      intro: 'La USIL considera desaprobado un periodo con promedio menor a 10,50, aunque hayas aprobado varios de sus cursos.',
      caption: 'Ejemplo ilustrativo: dos cursos aprobados y uno desaprobado',
      courses: [{ name: 'Matemática', grade: 7, credits: 4 }, { name: 'Lenguaje', grade: 12, credits: 3 }, { name: 'Marketing', grade: 13, credits: 3 }],
      note: 'Con 10,30 el periodo queda desaprobado. Si Matemática hubiera cerrado en 8, el promedio sería 107 ÷ 10 = 10,70.',
    },
    needed: {
      parts: [{ name: 'Evaluación permanente', grade: 12, weight: 25 }, { name: 'Examen parcial', grade: 11, weight: 25 }],
      note: 'El examen final también se redondea, así que un 9,50 cuenta como 10. Ingresa cada rubro ya redondeado y usa los pesos de tu sílabo (artículo 20).',
    },
    faqs: [
      { question: '¿Con cuánto se aprueba un curso en la USIL?', answer: 'Con 11 sobre 20 en pregrado regular, según el artículo 15. La nota final se redondea a entero, así que un 10,5 queda en 11.' },
      { question: '¿La USIL redondea cada evaluación o solo la nota final?', answer: 'Las dos. El artículo 15 aplica el redondeo a cada evaluación, a cada rubro y a la nota final del curso. Para que la cuenta se parezca a la oficial, ingresa las notas ya redondeadas.' },
      { question: '¿Qué diferencia hay entre el PPP y el PPA en la USIL?', answer: 'El PPP es el promedio de un solo periodo (artículo 17). El PPA reúne todos los cursos que llevaste, también los desaprobados y los de verano (artículo 16). Ambos se expresan con dos decimales.' },
      { question: '¿Un curso retirado afecta mi promedio en la USIL?', answer: 'No. El retiro de un curso o de todo el periodo no genera créditos cursados (artículo 18), por eso no entra en la división. No lo agregues a la calculadora.' },
    ],
  },
  {
    slug: 'usmp', shortName: 'USMP', name: 'Universidad de San Martín de Porres', label: 'la USMP',
    passing: 11, roundsFrom: 10.5, blackboard: false,
    hint: 'En la USMP es 11 y el 10,5 ya sube. Confirma la regla de tu facultad.',
    description: 'Calcula tu promedio ponderado semestral de la USMP con tus notas y créditos. La nota mínima general es 11 y los cursos desaprobados también cuentan. Gratis y sin registrarte.',
    sources: [{
      url: 'https://usmp.edu.pe/pdf/reglamentos/REGLAMENTO%20DE%20EVALUACION%20APRENDIZAJE.pdf',
      title: 'Reglamento de Evaluación del Aprendizaje de la USMP', version: 'actualizado al 7 de septiembre de 2015',
    }, {
      url: 'https://usmp.edu.pe/wp-content/uploads/2025/01/RESOLUCION-No-464-2024-CD-P-USMP-REGLAMENTO-DE-REGISTROS-ACADEMICOS-DE-LA-USMP.pdf',
      title: 'Reglamento de Registros Académicos de la USMP', version: 'aprobado el 4 de diciembre de 2024',
    }],
    caution: 'La nota mínima de 11 y el medio punto a favor vienen de un documento de 2015, y cada facultad puede tener reglas propias. Confírmalas en tu facultad antes de contar con ellas.',
    rules: [
      { label: 'Nota mínima para aprobar', value: '11 sobre 20', article: 'Artículos 2 y 31, Evaluación del Aprendizaje' },
      { label: 'Redondeo de la nota final', value: 'El medio punto cuenta a tu favor: 10,5 llega a 11', article: 'Artículo 2, Evaluación del Aprendizaje' },
      { label: 'Promedio ponderado semestral', value: 'Promedio final × créditos, entre los créditos del semestre', article: 'Artículo 9, Registros Académicos' },
      { label: 'Qué cursos cuentan', value: 'Los aprobados y los desaprobados', article: 'Artículo 9, Registros Académicos' },
      { label: 'Qué queda fuera del semestral', value: 'Retiros, abandonos, convalidaciones, nivelación, aplazados y subsanaciones', article: 'Artículo 9, Registros Académicos' },
    ],
    credits: {
      title: 'Un curso desaprobado también suma créditos.',
      intro: 'El promedio semestral de la USMP incluye todos los cursos que terminaste, los hayas aprobado o no.',
      caption: 'Ejemplo ilustrativo de un semestre con un curso desaprobado',
      courses: [{ name: 'Anatomía', grade: 10, credits: 4 }, { name: 'Metodología', grade: 14, credits: 3 }, { name: 'Ética', grade: 16, credits: 3 }],
      note: 'Si después rindes un examen de aplazados, esa nota no entra en el promedio semestral. No la agregues a la calculadora.',
    },
    needed: {
      parts: [{ name: 'Prácticas', grade: 12, weight: 40 }, { name: 'Examen parcial', grade: 8, weight: 30 }],
      note: 'Tu facultad puede pedir otros requisitos además de la nota. Revisa los pesos y las condiciones en tu sílabo.',
    },
    faqs: [
      { question: '¿Cuál es la nota mínima aprobatoria en la USMP?', answer: 'El Reglamento de Evaluación del Aprendizaje la fija en 11 sobre 20 (artículo 2). Ese documento es de 2015 y cada unidad académica lo aplica con reglas específicas (artículo 1), así que confirma la de tu facultad.' },
      { question: '¿Un 10,5 aprueba en la USMP?', answer: 'Según la regla general de 2015, sí: el medio punto cuenta a favor del alumno al promediar la nota final, y 10,5 llega a 11. Tu facultad puede aplicarlo con otras condiciones, por eso conviene confirmarlo antes.' },
      { question: '¿Qué cursos entran en el promedio ponderado semestral de la USMP?', answer: 'Los que aprobaste y los que desaprobaste en el semestre. El artículo 9 del Reglamento de Registros Académicos deja fuera los retiros, abandonos, convalidaciones, cursos de nivelación, aplazados y subsanaciones.' },
      { question: '¿Con cuántos decimales se expresa el promedio en la USMP?', answer: 'El artículo 9 no lo indica. La calculadora muestra dos decimales, así que compara el resultado con el que figura en tu récord académico.' },
    ],
  },
  {
    slug: 'upao', shortName: 'UPAO', name: 'Universidad Privada Antenor Orrego', label: 'la UPAO',
    passing: 11, roundsFrom: 10.5, blackboard: false,
    hint: 'En la UPAO es 11. El 10,5 ya sube a 11.',
    description: 'Calcula tu promedio ponderado de la UPAO con tus notas y créditos, y cuánto necesitas en la evaluación final para aprobar con 11. Gratis y sin registrarte.',
    sources: [{
      url: 'https://static.upao.edu.pe/upload/riu/2026/000005104-8675786-20260108100119.pdf',
      title: 'Reglamento de Estudios de Pregrado de la UPAO', version: 'versión 4.3, vigente desde el 30 de diciembre de 2025',
    }],
    caution: 'El reglamento de la UPAO habla del promedio ponderado, pero no publica la fórmula. Aquí multiplicamos cada nota por sus créditos, que es la forma habitual. Compara el resultado con el de tu Campus Virtual.',
    rules: [
      { label: 'Nota mínima para aprobar', value: '11 sobre 20', article: 'Artículo 95' },
      { label: 'Redondeo', value: 'La nota promocional es un entero: desde 0,5 sube', article: 'Artículo 94' },
      { label: 'Pesos', value: 'EP1 20 %, parcial 30 %, EP2 20 % y final 30 %. Tesis II tiene otros pesos', article: 'Anexo 04' },
      { label: 'Examen sustitutorio', value: 'Desde una nota promocional de 7. Reemplaza la más baja entre el parcial y el final, si te favorece', article: 'Artículos 106 y 107' },
      { label: 'Cursos con inhabilitación', value: 'No cuentan en el promedio semestral ni en el acumulativo', article: 'Artículo 100' },
    ],
    credits: {
      title: 'Los cursos con más créditos pesan más.',
      intro: 'Usa la nota promocional de cada curso, que ya es un entero, y sus créditos.',
      caption: 'Ejemplo ilustrativo de un ciclo con tres cursos',
      courses: [{ name: 'Curso A', grade: 11, credits: 4 }, { name: 'Curso B', grade: 15, credits: 3 }, { name: 'Curso C', grade: 13, credits: 3 }],
      note: 'No agregues los cursos en los que quedaste inhabilitado: el artículo 100 los deja fuera del promedio.',
    },
    needed: {
      parts: [{ name: 'Evaluación de proceso 1 (EP1)', grade: 12, weight: 20 }, { name: 'Evaluación parcial', grade: 8, weight: 30 }, { name: 'Evaluación de proceso 2 (EP2)', grade: 13, weight: 20 }],
      note: 'Son los pesos generales del anexo 04. Las notas son un ejemplo.',
    },
    faqs: [
      { question: '¿Cuál es la nota mínima para aprobar en la UPAO?', answer: 'Es 11 sobre 20, según el artículo 95. La nota promocional se redondea a un entero, así que un 10,5 sube a 11 y un 10,49 queda en 10 (artículo 94).' },
      { question: '¿Cuánto valen el parcial y el final en la UPAO?', answer: 'Cada uno vale 30 %. Las evaluaciones de proceso EP1 y EP2 valen 20 % cada una. En Tesis II los pesos son 15 %, 20 %, 30 % y 35 %, en el orden EP1, parcial, EP2 y final (anexo 04).' },
      { question: '¿Quién puede dar el examen sustitutorio en la UPAO?', answer: 'Quien tenga una nota promocional de 7 o más y pague el derecho. No se aplica en cursos que terminan en un producto, como tesis o proyectos, ni en los de salud con rotaciones en campos clínicos (artículos 107 y 109).' },
      { question: '¿Con cuántas faltas quedo inhabilitado en la UPAO?', answer: 'Con 30 % o más de inasistencias, y pierdes el derecho al sustitutorio (artículo 75). Ese curso no entra en tu promedio ponderado (artículo 100).' },
    ],
  },
  {
    slug: 'unsa', shortName: 'UNSA', name: 'Universidad Nacional de San Agustín de Arequipa', label: 'la UNSA',
    passing: 11, roundsFrom: 10.5, blackboard: false,
    hint: 'En la UNSA es 11. Los sílabos que revisamos aprueban desde 10,5.',
    description: 'Calcula tu promedio ponderado de la UNSA con tus notas y créditos, y cuánto necesitas en el último parcial para aprobar con 11. Gratis y sin registrarte.',
    sources: [{
      url: 'https://transparencia.unsa.edu.pe/bitstream/handle/123456789/571/RCU-0161-2021.pdf?sequence=1&isAllowed=y',
      title: 'Reglamento de Evaluación del Proceso Enseñanza Aprendizaje por Competencias de la UNSA', version: 'Resolución de Consejo Universitario 0161-2021',
    }, {
      url: 'https://fec.unsa.edu.pe/wp-content/uploads/2025/10/SILABO-470-CIUDADANIA-E-INTERCULTURALIDAD-Ano-2025-Ciclo-B.pdf',
      title: 'Sílabo de Ciudadanía e Interculturalidad', version: 'ciclo 2025-B',
    }],
    caution: 'El reglamento de la UNSA fija el 11, pero no dice cómo se redondea ni cómo se calcula el promedio ponderado. El 10,5 sale de sílabos oficiales y cada facultad puede tener reglas propias, así que revisa el tuyo. Para el promedio multiplicamos cada nota por sus créditos, que es la forma habitual.',
    rules: [
      { label: 'Nota mínima para aprobar', value: '11 sobre 20', article: 'Artículo 8' },
      { label: 'Redondeo', value: 'Se aprueba desde 10,5 y solo se redondea el promedio final, no las notas parciales', article: 'Sílabo 2025-B' },
      { label: 'Pesos', value: 'Los que indique el sílabo de cada curso', article: 'Artículos 10 y 14' },
      { label: 'Abandono', value: 'Si no asistes al menos al 80 % de las actividades programadas', article: 'Artículo 17' },
      { label: 'Reglas de tu facultad', value: 'Cada facultad o escuela puede tener su propio reglamento de evaluación', article: 'Primera disposición final' },
    ],
    credits: {
      title: 'Los cursos con más créditos pesan más.',
      intro: 'Usa la nota final de cada curso y sus créditos.',
      caption: 'Ejemplo ilustrativo de un semestre con tres cursos',
      courses: [{ name: 'Curso A', grade: 14, credits: 4 }, { name: 'Curso B', grade: 11, credits: 3 }, { name: 'Curso C', grade: 16, credits: 3 }],
      note: 'Es un ejemplo. Compara tu resultado con el que publica el sistema académico de la UNSA.',
    },
    needed: {
      parts: [{ name: 'Primera evaluación parcial', grade: 9, weight: 30 }, { name: 'Segunda evaluación parcial', grade: 10, weight: 30 }],
      note: 'Las notas y los porcentajes son un ejemplo. Usa los pesos de tu sílabo.',
    },
    faqs: [
      { question: '¿Cuál es la nota mínima para aprobar en la UNSA?', answer: 'La nota aprobatoria final es 11 sobre 20, según el artículo 8 del reglamento de evaluación. Los sílabos que revisamos aprueban desde 10,5 en el promedio final.' },
      { question: '¿Con 10,5 apruebo en la UNSA?', answer: 'Según los sílabos que revisamos, sí, porque el promedio final se redondea. El reglamento general no lo dice, así que confírmalo en el sílabo de tu curso. Las notas parciales no se redondean por separado.' },
      { question: '¿Cuántas faltas puedo tener en la UNSA?', answer: 'Hasta el 20 % de las actividades del curso, con razones justificadas. Si no llegas al 80 % de asistencia quedas en abandono y no te evalúan, salvo casos excepcionales que revisa tu escuela (artículos 17 y 18).' },
      { question: '¿Cuánto tiempo tengo para reclamar una nota en la UNSA?', answer: 'Hasta 48 horas desde que recibes el resultado, según los artículos 21 y 22.' },
    ],
  },
  {
    slug: 'upsjb', shortName: 'UPSJB', name: 'Universidad Privada San Juan Bautista', label: 'la UPSJB',
    passing: 11, roundsFrom: 10.5, blackboard: false,
    hint: 'En la UPSJB es 11 en pregrado. El 10,5 ya sube a 11.',
    description: 'Calcula tu promedio ponderado de la UPSJB con tus notas y créditos, y cuánto necesitas en el examen final para aprobar con 11. Gratis y sin registrarte.',
    sources: [{
      url: 'https://www.upsjb.edu.pe/wp-content/uploads/2025/08/RCU-Reglamento-de-Actividades-Academicas-version-13.8.pdf',
      title: 'Reglamento de Actividades Académicas de la UPSJB', version: 'versión 13.8, del 1 de agosto de 2025',
    }, {
      url: 'https://www.upsjb.edu.pe/doc/Directiva_Academicas.pdf',
      title: 'Directiva de Actividades Académicas', version: 'Resolución Rectoral 191-2009',
    }],
    caution: 'El reglamento actual de la UPSJB dice que el promedio final se redondea, pero no desde qué decimal. El 0,5 sale de una directiva de 2009, así que confírmalo con tu escuela. Tampoco publica la fórmula del promedio ponderado: aquí multiplicamos cada nota por sus créditos, que es la forma habitual.',
    rules: [
      { label: 'Nota mínima para aprobar', value: '11 sobre 20 en pregrado', article: 'Artículo 27.3' },
      { label: 'Redondeo del promedio final', value: 'Va a un número entero. La directiva de 2009 precisa que sube desde 0,5', article: 'Artículo 27.3 y directiva, 5.5.8' },
      { label: 'Notas de cada evaluación', value: 'Llevan hasta dos decimales', article: 'Artículo 27.6' },
      { label: 'Examen de aplazado', value: 'Desde un promedio final de 7. La nota máxima es 12', article: 'Artículo 29' },
      { label: 'Ampliación de créditos', value: 'Hasta cinco más, con promedio ponderado de 14 y todo aprobado el semestre anterior', article: 'Artículo 14' },
    ],
    credits: {
      title: 'Los cursos con más créditos pesan más.',
      intro: 'Usa el promedio final de cada asignatura y sus créditos.',
      caption: 'Ejemplo ilustrativo de un semestre con tres asignaturas',
      courses: [{ name: 'Asignatura A', grade: 12, credits: 5 }, { name: 'Asignatura B', grade: 15, credits: 4 }, { name: 'Asignatura C', grade: 13, credits: 3 }],
      note: 'Con ese 13,25 no alcanzarías el 14 que pide el artículo 14 para ampliar créditos.',
    },
    needed: {
      parts: [{ name: 'Evaluaciones del curso', grade: 11, weight: 25 }, { name: 'Examen parcial', grade: 8, weight: 25 }],
      note: 'Las notas y los porcentajes son un ejemplo. La metodología de evaluación está en el sílabo de cada asignatura (artículo 27.11).',
    },
    faqs: [
      { question: '¿Cuál es la nota mínima para aprobar en la UPSJB?', answer: 'En pregrado es 11 sobre 20, según el artículo 27.3. En maestrías y segundas especialidades es 14, y en el residentado médico, 13.' },
      { question: '¿Quién puede dar el examen de aplazado en la UPSJB?', answer: 'Quien desaprobó con un promedio final de 7 o más. No se aplica en cursos vacacionales ni si llegaste al límite de inasistencias (artículo 29).' },
      { question: '¿Cuál es la nota máxima del aplazado en la UPSJB?', answer: 'Es 12, según el artículo 29.9.' },
      { question: '¿Cuánto vale una evaluación que no rendí en la UPSJB?', answer: 'Se registra como NSP, que equivale a cero (artículo 27.8). Para el examen parcial y la práctica calificada puedes pedir el examen de rezagado, pero no para el examen final (artículo 28).' },
    ],
  },
  {
    slug: 'unicesar', shortName: 'Unicesar', name: 'Universidad Popular del Cesar', label: 'la Unicesar',
    seoTitle: 'Calculadora de notas Universidad Popular del Cesar (UPC) | Campus',
    scale: '0-5', country: 'Colombia', passing: 3, roundsFrom: 2.95, roundsEachGrade: 0.1, blackboard: false,
    hint: 'En la Unicesar es 3. El 2,95 ya sube a 3.',
    description: 'Calcula tus notas de la Universidad Popular del Cesar, de 0 a 5: tu promedio por créditos y cuánto necesitas en el último corte para pasar con 3. Gratis y sin registrarte.',
    sources: [{
      url: 'https://www.unicesar.edu.co/transparencia/reglamento-estudiantil/',
      title: 'Reglamento Estudiantil de la Universidad Popular del Cesar', version: 'Acuerdo 009 de 1994 con las modificaciones que publica la universidad',
    }],
    caution: 'El reglamento habla del promedio ponderado y de los créditos, pero no publica la fórmula. Aquí multiplicamos cada nota por sus créditos, que es la forma habitual. Compara el resultado con el de tu sistema académico.',
    rules: [
      { label: 'Nota mínima para aprobar', value: '3 sobre 5', article: 'Artículo 48' },
      { label: 'Redondeo', value: 'Las notas parciales y definitivas llevan una décima: desde cinco centésimas suben', article: 'Artículo 48' },
      { label: 'Habilitación', value: 'Para asignaturas teóricas perdidas con 2,0 o más. La nota de ese examen pasa a ser la final', article: 'Artículo 38' },
      { label: 'Perder por inasistencia', value: 'La nota definitiva queda en 0,0', article: 'Artículo 31' },
      { label: 'Créditos adicionales', value: 'Hasta cuatro más por semestre con un promedio ponderado acumulado de 4,0 o más', article: 'Artículo 16' },
    ],
    credits: {
      title: 'Las asignaturas con más créditos pesan más.',
      intro: 'Usa la nota definitiva de cada asignatura, con una décima, y sus créditos.',
      caption: 'Ejemplo ilustrativo de un semestre con una asignatura perdida',
      courses: [{ name: 'Cálculo', grade: 2.8, credits: 4 }, { name: 'Química', grade: 3.5, credits: 3 }, { name: 'Inglés', grade: 4, credits: 2 }],
      note: 'Si habilitas Cálculo y sacas 3,4, esa pasa a ser su nota final (artículo 38). Cambia el 2,8 por 3,4 para ver cómo quedaría.',
    },
    needed: {
      parts: [{ name: 'Primer corte', grade: 2.5, weight: 30 }, { name: 'Segundo corte', grade: 3, weight: 30 }],
      note: 'Los porcentajes son un ejemplo: el reglamento deja que los fije el Consejo Académico (artículo 50). Usa los que te dio tu docente.',
    },
    faqs: [
      { question: '¿Con cuánto se pasa una asignatura en la Universidad Popular del Cesar?', answer: 'Con 3 sobre 5, según el artículo 48 del Reglamento Estudiantil. Como las centésimas suben a la décima siguiente desde cinco, un 2,95 queda en 3,0 y un 2,94 queda en 2,9.' },
      { question: '¿Puedo habilitar si perdí una asignatura en la Unicesar?', answer: 'Si es teórica y tu nota no baja de 2,0, sí. También debes haber aprobado al menos el 60 % de los créditos que matriculaste ese semestre. Lo indican los artículos 38 y 39.' },
      { question: '¿Cuántas fallas hacen perder una asignatura en la Unicesar?', answer: 'Más del 10 % de las horas con docente en los cursos teórico-prácticos o más del 20 % en los teóricos. En ese caso la nota definitiva es 0,0 (artículo 31).' },
      { question: '¿Esta calculadora es para la UPC de Colombia o la del Perú?', answer: 'Es para la Universidad Popular del Cesar, en Colombia, con notas de 0 a 5. La Universidad Peruana de Ciencias Aplicadas también se llama UPC, pero califica de 0 a 20 y tiene su propia calculadora.' },
    ],
  },
];
