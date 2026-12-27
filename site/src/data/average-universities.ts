// Reglas de notas por universidad. Cada dato sale del reglamento oficial enlazado en `source`:
// si un reglamento no confirma la nota mínima, el redondeo y la ponderación por créditos, la universidad no entra aquí.
export type CreditCourse = { name: string; grade: number; credits: number };
export type WeightedPart = { name: string; grade: number; weight: number };
export type AverageUniversity = {
  slug: string;
  shortName: string;
  name: string;
  /** Con artículo, para usarlo dentro de una frase. */
  label: string;
  passing: number;
  /** Desde qué nota del curso se aprueba al redondear. */
  roundsFrom: number;
  hint: string;
  description: string;
  /** Campus puede leer sus notas en Blackboard. */
  blackboard: boolean;
  source: { url: string; title: string; version: string };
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
    source: {
      url: 'https://www.utp.edu.pe/web/sites/default/files/2026-09/REC-RG005_Reglamento_de_Estudios_de_Pregrado_v17-PT.pdf',
      title: 'Reglamento de Estudios de Pregrado de la UTP', version: 'versión 17, aprobada el 24 de setiembre de 2026',
    },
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
    source: {
      url: 'https://www.upn.edu.pe/hubfs/institucionales/transparencia/documentos/reglamento-de-estudios-de-pregrado.pdf',
      title: 'Reglamento de Estudios de Pregrado de la UPN', version: 'versión 30, publicada el 18 de agosto de 2026',
    },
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
    source: {
      url: 'https://www.cientifica.edu.pe/wp-content/uploads/2026/04/REGLAMENTO-DE-ESTUDIOS-DE-PREGRADO-02.06.2025-acta.pdf',
      title: 'Reglamento de Estudios de Pregrado de la Universidad Científica del Sur', version: 'actualizado en junio de 2025',
    },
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
    source: {
      url: 'https://ucontinental.edu.pe/documentos/informacion_institucional/reglamento-academico.pdf',
      title: 'Reglamento Académico 2026 de la Universidad Continental', version: 'con modificaciones hasta el 30 de octubre de 2026',
    },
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
];
