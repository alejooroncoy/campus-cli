# Solicitudes de plataformas para Campito

Antes de habilitar el formulario, aplicar `campito-platforms.sql` con el propietario de la base de Campus. Usar bases y claves separadas en preview y producción. Para el usuario dedicado del endpoint, sin acceso a tablas, conceder únicamente:

```sql
GRANT USAGE ON SCHEMA campus_growth TO campito_writer;
GRANT EXECUTE ON FUNCTION campus_growth.request_platform(text[],text,text,text,text,text,text,text) TO campito_writer;
```

Configurar en el servidor de Vercel `CAMPUS_PLATFORMS_DATABASE_URL` con ese usuario y `CAMPUS_PLATFORMS_SECRET` con 32 bytes aleatorios en hexadecimal, independientes de UCAL. Conservar la clave en el gestor de secretos para descifrar los correos pendientes. Sin configuración, la API devuelve 503. No hay envíos de correo automáticos.

Consulta privada para priorizar por número de solicitudes, no por usuarios únicos:

```sql
SELECT platform, count(*) AS solicitudes
FROM campus_growth.platform_requests CROSS JOIN LATERAL unnest(platforms) AS p(platform)
GROUP BY platform ORDER BY solicitudes DESC;
```

Al atender la solicitud, usar solo los correos opcionales para el aviso solicitado (función `decryptWaitlistEmail` de `src/lib/ucal-waitlist.mjs` con la clave de plataformas). Borrar las filas atendidas, incluidas las que no tienen correo. Para una retirada por código, usar una consulta parametrizada con el rol operador: `DELETE FROM campus_growth.platform_requests WHERE id = $1::uuid`. No publicar códigos ni correos. El contador separado permite cinco envíos por IP al día UTC y se limpia en el siguiente envío de otro día.
