/** Ejemplo de ancho fijo del manual de CONTPAQi Nóminas, páginas 4-11 y 4-12.
 * No equivale a validar el CFG ni debe usarse para pagar sin probar la importación. */
export interface ContpaqiClockDraftMovement {
  incidenceDescription: string;
  value: string;
  date: string;
  year: string;
  periodType: string;
  periodNumber: string;
}
export interface ContpaqiClockDraftEmployee {
  employeeCode: string;
  movements: ContpaqiClockDraftMovement[];
}
export interface ContpaqiClockDraftInput {
  /** Los marcadores y formatos deben confirmarse con el CFG real de la instalación. */
  employeePrefix: string;
  movementPrefix: string;
  employees: ContpaqiClockDraftEmployee[];
}

function ascii(value: string, field: string, max: number, allowEmpty = false) {
  if ((!allowEmpty && !value.trim()) || value.length > max || !/^[\x20-\x7e]*$/.test(value))
    throw new Error(`${field}: usa hasta ${max} caracteres ASCII y completa el dato`);
  return value;
}
function write(line: string[], position: number, width: number, value: string, align: 'left' | 'right', field: string, empty = false) {
  const text = ascii(value, field, width, empty);
  const padded = align === 'left' ? text.padEnd(width, ' ') : text.padStart(width, ' ');
  for (let index = 0; index < width; index++) line[position - 1 + index] = padded[index]!;
}

/** Produce un borrador ASCII; cada registro tiene 17 o 122 caracteres, sin contar CRLF. */
export function buildContpaqiClockDraft(input: ContpaqiClockDraftInput): Buffer {
  ascii(input.employeePrefix, 'Marcador de empleado', 6, true);
  ascii(input.movementPrefix, 'Marcador de movimiento', 2, true);
  if (!input.employees.length) throw new Error('Agrega al menos un empleado con movimientos');
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const employee of input.employees) {
    const employeeCode = ascii(employee.employeeCode.trim(), 'Código de empleado', 9);
    if (seen.has(employeeCode)) throw new Error('Cada empleado debe aparecer una sola vez');
    seen.add(employeeCode);
    if (!employee.movements.length) throw new Error('Cada empleado debe tener al menos un movimiento');
    const header = Array<string>(17).fill(' ');
    write(header, 1, 6, input.employeePrefix, 'left', 'Marcador de empleado', true);
    write(header, 7, 9, employeeCode, 'left', 'Código de empleado');
    lines.push(header.join(''));
    for (const movement of employee.movements) {
      if (!/^\d{4}$/.test(movement.year)) throw new Error('Ejercicio: escribe un año de cuatro dígitos');
      if (!/^\d{1,3}$/.test(movement.periodNumber)) throw new Error('Número de periodo: escribe de uno a tres dígitos');
      // El formato decimal y la fecha se suministran expresamente: el manual no fija esos detalles para todos los CFG.
      if (!/^\d+(?:[.,]\d+)?$/.test(movement.value)) throw new Error('Valor: escribe una cantidad numérica sin signo');
      const detail = Array<string>(122).fill(' ');
      write(detail, 1, 2, input.movementPrefix, 'left', 'Marcador de movimiento', true);
      write(detail, 3, 33, movement.incidenceDescription.trim(), 'left', 'Descripción de incidencia');
      write(detail, 37, 12, movement.value, 'right', 'Valor');
      write(detail, 50, 15, movement.date.trim(), 'left', 'Fecha');
      write(detail, 69, 4, movement.year, 'left', 'Ejercicio');
      write(detail, 94, 9, movement.periodType.trim(), 'left', 'Tipo de periodo');
      write(detail, 117, 3, movement.periodNumber, 'right', 'Número de periodo');
      write(detail, 120, 1, '2', 'left', 'Constante');
      lines.push(detail.join(''));
    }
  }
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'ascii');
}
