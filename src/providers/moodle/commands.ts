import type { Command } from 'commander';

type Run = (tool: string, args: Record<string, unknown>) => Promise<void>;

/** Same commands for local and hosted execution. The caller chooses the transport. */
export function moodleCommands(program: Command, run: Run) {
  program.command('whoami').description('Mostrar mi perfil de Moodle').action(() => run('moodle_whoami', {}));
  program.command('status').description('Verificar identidad y cursos en Moodle').option('--json')
    .action(() => run('campus_check_connection', {}));
  const courses = program.command('courses').description('Cursos de Moodle');
  courses.command('list').description('Listar cursos de Moodle').option('--json')
    .option('--limit <n>', 'Cursos por página (1 a 100)', Number, 50)
    .option('--offset <n>', 'Posición inicial', Number, 0)
    .option('--classification <value>', 'all, inprogress, past o future', 'all')
    .action(({ limit, offset, classification }) => run('moodle_list_courses', { limit, offset, classification }));
  courses.command('contents <courseId>').description('Ver secciones y actividades').option('--json')
    .action(courseId => run('moodle_list_contents', { courseId }));
  courses.command('grades <courseId>').description('Ver calificaciones y comentarios').option('--json')
    .action(courseId => run('moodle_get_grades', { courseId }));
  program.command('assignments').description('Tareas de Moodle')
    .command('list <courseId>').description('Ver fechas y estado de las entregas').option('--json')
    .action(courseId => run('moodle_list_assignments', { courseId }));
}
