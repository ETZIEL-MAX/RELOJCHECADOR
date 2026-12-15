import type { PayrollRuleSetInput } from '@relochecador/shared';

const early = {
  PROPORTIONAL: 'se descuenta de forma proporcional el tiempo que faltó',
  INCIDENT_ONLY: 'se registra como incidencia, sin descuento automático',
  NONE: 'no genera descuento',
} as const;

/** Borrador del reglamento armado con las reglas que RH ya configuró. No es un documento legal: necesita revisión. */
export function draftRulesText(company: string, rules: PayrollRuleSetInput) {
  const lines = [
    `REGLAMENTO INTERNO DE TRABAJO · ${company}`,
    '',
    'BORRADOR generado automáticamente a partir de las reglas configuradas en RELO. Debe revisarlo un abogado y formalizarse conforme a la ley antes de aplicarse. Borra esta nota cuando esté revisado.',
    '',
    '1. Registro de asistencia',
    'Todas las personas trabajadoras registran su entrada y su salida en la aplicación de la empresa, dentro del lugar de trabajo que les corresponde y con verificación de su rostro. Está prohibido checar por otra persona o simular la ubicación; esas checadas se envían a revisión. Si no hay internet, la checada se guarda y se envía sola al recuperarse la conexión, con la hora en que realmente ocurrió.',
    '',
    '2. Puntualidad',
    `La tolerancia de entrada es de ${rules.toleranceMin} minutos. A partir del minuto ${rules.lateFromMin} se registra un retardo, y un retardo de ${rules.severeLateMin} minutos o más se considera grave.`,
    `Cada ${rules.latesPerAbsence} retardos en el periodo de pago equivalen a una falta.`,
    '',
    '3. Faltas',
    `La falta injustificada se descuenta del pago del periodo.${rules.absenceDeductsSeventhDay ? ' La falta injustificada también afecta el pago del séptimo día.' : ''}`,
    rules.missingPunchIsAbsence ? 'Si falta la checada de entrada o la de salida, ese día se considera falta salvo que RH lo justifique.' : 'Si falta una checada, RH revisa el caso antes de considerarlo falta.',
    '',
    '4. Salida anticipada',
    `Cuando alguien sale antes de su hora, ${early[rules.earlyLeaveMode]}.`,
    '',
    '5. Comida y descansos',
    rules.requireBreakPunches
      ? `Se debe checar la salida y el regreso de la comida. La tolerancia de regreso es de ${rules.breakToleranceMin} minutos; si se excede, ${early[rules.breakExceededMode]}.`
      : `El tiempo de comida está contemplado en el horario. Si se registra y se excede la tolerancia de ${rules.breakToleranceMin} minutos, ${early[rules.breakExceededMode]}.`,
    '',
    '6. Horas extra y días festivos',
    `Las horas extra deben estar autorizadas por la empresa. Se pagan dobles hasta ${rules.overtimeDoubleHours} horas por semana y triples después. El trabajo en día festivo se paga con un factor de ${rules.holidayMultiplier}.`,
    '',
    '7. Revisión de horas antes del pago',
    'Antes de cada pago, la empresa publica las horas del periodo. La persona trabajadora las revisa con el escaneo de su rostro, ve el desglose de sus descuentos y, si está de acuerdo, lo confirma con un segundo escaneo. Si no está de acuerdo, lo comunica a Recursos Humanos antes de confirmar.',
    '',
    '8. Conocimiento del reglamento',
    'Cada persona trabajadora debe leer este reglamento y confirmar en la aplicación que lo conoce.',
  ];
  return lines.join('\n');
}
