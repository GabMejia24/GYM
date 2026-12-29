/** What is asked before a workout of another device goes on here, wherever it is offered. */
export const takeOverText = (sessionName: string) => ({
  title: 'Continuar aquí',
  text: `El entreno de ${sessionName} pasa a este teléfono. Hazlo solo si ya no vas a anotar en el otro dispositivo.`,
  action: 'Continuar en este teléfono',
});
