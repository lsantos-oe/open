/** Feriados nacionais, estaduais e municipais da cidade de São Paulo. Dos pontos facultativos, só os
 *  que a empresa folga: Carnaval (segunda e terça) e as vésperas de Natal e de Ano Novo.
 *  2027: Decreto municipal 65.814/26, divulgado pela Prefeitura em 17/12/2026. */
export const SP_HOLIDAYS: Record<number, [date: string, name: string][]> = {
  2027: [
    ['2027-01-01', 'Confraternização Universal'],
    ['2027-01-25', 'Aniversário de São Paulo'],
    ['2027-02-08', 'Carnaval'],
    ['2027-02-09', 'Carnaval'],
    ['2027-03-26', 'Paixão de Cristo'],
    ['2027-04-21', 'Tiradentes'],
    ['2027-05-01', 'Dia do Trabalho'],
    ['2027-05-27', 'Corpus Christi'],
    ['2027-07-09', 'Revolução Constitucionalista'],
    ['2027-09-07', 'Independência do Brasil'],
    ['2027-10-12', 'Nossa Senhora Aparecida'],
    ['2027-11-02', 'Finados'],
    ['2027-11-15', 'Proclamação da República'],
    ['2027-11-20', 'Dia da Consciência Negra'],
    ['2027-12-24', 'Véspera de Natal'],
    ['2027-12-25', 'Natal'],
    ['2027-12-31', 'Véspera de Ano Novo'],
  ],
}

/** Junta os feriados do ano aos cadastrados. O que já existe, com nome, fica como está. */
export function mergeHolidays(year: number, holidays: string[], names: Record<string, string>) {
  const list = SP_HOLIDAYS[year] ?? []
  return {
    missing: list.filter(([d]) => !holidays.includes(d)).length,
    holidays: [...new Set([...holidays, ...list.map(([d]) => d)])].sort(),
    holidayNames: { ...Object.fromEntries(list), ...names },
  }
}
