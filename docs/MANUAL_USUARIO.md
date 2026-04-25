# Manual de usuario — PyG Intelligence v2.0

Guía práctica para **Santiago** (y cualquier analista): cómo usar el dashboard de hidrocarburos en el día a día.

## 1. Pantalla principal

Al abrir la aplicación ves tres zonas:

1. **Barra superior (Navbar)** — título, acceso a **Inicio** e **Insights**, e indicador del **año activo** de datos.
2. **Columna izquierda (Dashboard)** — filtros por **Empresa** y **Provincia**, y selector de **Año de datos** (2025 / 2026).
3. **Centro** — **mapa** con pozos.
4. **Columna derecha** — **Asistente IA** (chat).

Podés **colapsar el chat** con el botón en la cabecera del panel (flecha); el mapa gana espacio. Para volver a ver el asistente, usá el botón flotante **IA** en el borde de la pantalla. El ancho del panel y si está colapsado se **recuerdan** entre sesiones en este navegador.

## 2. Filtros (sidebar)

### Año de datos

El desplegable **Año de datos** cambia todo el conjunto: opciones del mapa, listas de empresas y provincias, y el contexto que recibe el asistente. Al cambiar de año, los filtros de empresa y provincia se **reinician** para evitar combinaciones incoherentes.

### Empresa y provincia

- Marcá una o más **empresas** y/o **provincias** para acotar los puntos del mapa (modo normal).
- Las listas se cargan desde el backend según el año elegido.
- Si el **chat** sugiere una operadora o provincia concreta, la app puede **añadir** esas opciones a los filtros y hacer un scroll suave hasta el ítem en la lista (resaltado breve).

## 3. Mapa

- **Vista general**: los pozos aparecen agrupados en clusters; al acercar el zoom se separan.
- **Después de una consulta con siglas**: los pozos devueltos por la IA se muestran con marcadores **naranjas** más visibles; el mapa **ajusta el zoom** para encuadrarlos.
- Si la pregunta lista muchos pozos, el mapa pide los puntos necesarios para ese año aunque los filtros de la barra lateral digan otra cosa (prioridad del chat para no “perder” pozos en pantalla).

**Cómo interpretar**: cada círculo es un pozo con coordenadas válidas en el dataset; el tooltip muestra la **sigla**. La densidad refleja la muestra priorizada por producción en modo normal, o el subconjunto que devolvió la consulta cuando el asistente filtra por siglas.

## 4. Asistente IA (chat)

### Cómo preguntar

Escribí en lenguaje natural sobre **producción, pozos, operadoras, provincias, cuencas, siglas, períodos, estado del pozo**, etc. Ejemplos:

- “¿Cuánto petróleo sumó YPF en 2025 por mes?”
- “Listado de pozos activos en Neuquén”
- “Datos del pozo [SIGLA]”

Enviá con el botón de envío o la acción equivalente del teclado.

### Qué ver en la respuesta

- **Texto del asistente** — resumen en castellano.
- **SQL generado** — sección colapsable “SQL generado” para revisar o auditar la consulta.
- **Tabla de resultados** — cuando hay filas; en respuestas muy anchas la UI puede mostrar tarjetas en lugar de tabla.

### Sincronización con filtros y mapa

Cuando la respuesta incluye **siglas de pozos**, el mapa filtra para mostrar esos pozos y **enfoca** la vista. Si el modelo indica **empresa** o **provincia** para la UI, se aplican como filtros adicionales en la barra lateral (sin borrar manualmente lo que ya habías elegido, salvo que una nueva respuesta del asistente reemplace sus aportes previos).

Si algo queda confuso, cambiá de pregunta o el año de datos; al cambiar el año, el chat sigue abierto pero los filtros asistente/mapas se alinean al nuevo dataset.

## 5. Panel Insights

Desde la barra superior, **Insights** abre un modal con:

- **Total de consultas** registradas en la auditoría local.
- **Tokens consumidos** (prompt + completion).
- **Gasto estimado (USD)** según la tarifa de referencia configurada en el sistema.
- **Últimas consultas** — texto de la pregunta, desglose de tokens y costo por fila.

Sirve para control de uso y transparencia de costos frente al modelo de lenguaje.

## 6. Consejos prácticos

- Si el asistente responde que solo atiende consultas del dominio de pozos, reformulá la pregunta en términos de producción o ubicación.
- Si no hay filas, puede ser un filtro muy estricto o un nombre mal escrito; probá otra operadora o revisá el SQL generado.
- El panel de chat se puede **redimensionar** arrastrando el separador vertical entre mapa y chat (entre 320 px y un máximo relativo al ancho de la ventana).

Para detalle de API, datos y lógica interna, ver [MANUAL_TECNICO.md](MANUAL_TECNICO.md).
