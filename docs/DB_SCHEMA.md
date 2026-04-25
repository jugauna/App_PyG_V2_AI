# DB Schema (Parquet)

Esquema real de los datasets `wells_2025.parquet` y `wells_2026.parquet`, extraido con DuckDB (`DESCRIBE SELECT * FROM read_parquet(...)`).

## Archivos

- `data/parquet/wells_2025.parquet`
- `data/parquet/wells_2026.parquet`

## Reglas de negocio y normalización (consultas SQL)

Estas reglas son **obligatorias** para el agente y para cualquier SQL generado sobre estos datos.

### Texto y acentos (DuckDB)

- Todo filtro sobre columnas de texto (`VARCHAR`) debe usar **mayúsculas** y **`LIKE` con comodines**:  
  `WHERE ... UPPER(<columna>) LIKE '%<FRAGMENTO>%'`.
- Los filtros deben ser **insensibles a acentos**: el usuario puede escribir "Neuquén" y la base debe matchear "NEUQUEN".  
  Usá esta normalización (reutilizá la misma expresión sobre la columna y sobre el literal buscado):

```sql
-- Normalizar para comparar sin tildes (español Argentina)
TRANSLATE(UPPER(COALESCE(<columna>, '')),
  'ÁÉÍÓÚÑÜÀÈÌÒÙÂÊÎÔÛÄËÏÖÜ',
  'AEIOUNUAEIOUAEIOUAEIOU')
```

Ejemplo para `empresa` y término `ypf`:

```sql
TRANSLATE(UPPER(COALESCE(empresa, '')), 'ÁÉÍÓÚÑÜÀÈÌÒÙÂÊÎÔÛÄËÏÖÜ', 'AEIOUNUAEIOUAEIOUAEIOU')
LIKE '%' || TRANSLATE(UPPER('ypf'), 'ÁÉÍÓÚÑÜÀÈÌÒÙÂÊÎÔÛÄËÏÖÜ', 'AEIOUNUAEIOUAEIOUAEIOU') || '%'
```

### Modo de consulta: Resumen vs listado

- **Resumen** (totales, promedios, evolución, “cuánto produjo…”, comparar períodos): usar `GROUP BY` (mes, empresa, provincia, etc.) y **`ROUND(..., 2)`** en métricas.
- **Listado** (“cuáles son”, “lista de”, “mostrame los pozos”): devolver filas identificables con **`sigla`**, **`idpozo`**, **`tipoestado`** y contexto mínimo; si el usuario no pide un límite mayor, **`LIMIT 20`** para no saturar la UI.
- **Pozo por sigla**: si el usuario nombra una **sigla** concreta, priorizar una **ficha agregada** del pozo (ubicación, operadora, `ROUND(SUM(prod_pet),2)`, `ROUND(SUM(prod_gas),2)` anual, estado) salvo que pida explícitamente detalle mensual.

### Métricas numéricas

- Toda **métrica numérica** devuelta en el `SELECT` (promedios, sumas, `prod_*` mostrados como resultado agregado o en tablas resumen) debe ir como **`ROUND(<expresión>, 2)`**.  
  No redondear identificadores enteros de tiempo (`mes`, `anio`) ni `sigla` / claves textuales.

### Identificación de pozos

- Para listar o identificar pozos en resultados, **priorizá siempre `sigla`** sobre `idpozo` (mostrá `sigla` en el SELECT; evitá depender de `idpozo` salvo que el usuario pida explícitamente el id interno).

### Estado operativo (`tipoestado`)

- Los valores de negocio para estado se expresan como **`ACTIVO`**, **`INACTIVO`**, etc.  
  Al filtrar, normalizá con `UPPER` + `TRANSLATE` (mismo mapa de acentos) y `LIKE` si hace falta coincidencia parcial.

### Unidades (reporting)

| Columna     | Significado              | Unidad en textos |
|------------|---------------------------|------------------|
| `prod_pet` | Producción de petróleo    | **m³**           |
| `prod_gas` | Producción de gas         | **Mm³**          |
| `prod_agua`| Producción de agua        | m³ (si se cita)  |

## Columnas y tipos

| Columna | Tipo DuckDB | Nullable |
|---|---|---|
| `sigla` | `VARCHAR` | YES |
| `anio` | `BIGINT` | YES |
| `mes` | `DOUBLE` | YES |
| `idpozo` | `DOUBLE` | YES |
| `empresa` | `VARCHAR` | YES |
| `yacimiento` | `VARCHAR` | YES |
| `provincia` | `VARCHAR` | YES |
| `cuenca` | `VARCHAR` | YES |
| `latitud` | `DOUBLE` | YES |
| `longitud` | `DOUBLE` | YES |
| `prod_pet` | `DOUBLE` | YES |
| `prod_gas` | `DOUBLE` | YES |
| `prod_agua` | `DOUBLE` | YES |
| `tipo_de_recurso` | `VARCHAR` | YES |
| `profundidad_medida` | `DOUBLE` | YES |
| `fecha_inicio_perf` | `VARCHAR` | YES |
| `fecha_fin_perf` | `VARCHAR` | YES |
| `tipoestado` | `VARCHAR` | YES |
| `tipoextraccion` | `VARCHAR` | YES |

## Nota operativa

Los dos Parquet anuales (`2025` y `2026`) comparten exactamente el mismo orden de columnas y tipos.

## Meses (reporte en lenguaje natural)

La columna `mes` usa valores numéricos **1 a 12**. En resúmenes para el usuario, los nombres son:  
Enero, Febrero, Marzo, Abril, Mayo, Junio, Julio, Agosto, Septiembre, Octubre, Noviembre, Diciembre.
