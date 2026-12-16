// Versión independiente (solo la tablet): la web no debe pedir nada a internet, ni siquiera los mosaicos del mapa.
let standalone = false;
export const setStandalone = (value: boolean) => { standalone = value; };
export const isStandalone = () => standalone;
