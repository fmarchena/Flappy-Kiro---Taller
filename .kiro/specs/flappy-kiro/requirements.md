# Laboratorio 1: requisitos de Flappy Kiro

## Objetivo
Crear un juego retro para navegador. El escenario avanza continuamente y el jugador guía a un fantasma entre pares de tuberías. La meta es superar la mayor cantidad de obstáculos antes de chocar.

## Requisito 1. Empezar y controlar el fantasma
**Historia:** Como jugador, quiero iniciar y controlar el salto sin tener que aprender varios controles.

1. Cuando se carga el juego, Flappy Kiro debe mostrar el título y cómo jugar, con el marcador en cero.
2. Cuando el jugador pulsa Espacio o toca el área de juego desde la pantalla inicial, Flappy Kiro debe iniciar la partida y dar el primer impulso.
3. Mientras la partida está activa, Flappy Kiro debe aplicar gravedad y dar un impulso hacia arriba por cada pulsación o toque, sin repetir la acción al mantener la tecla presionada.

## Requisito 2. Atravesar obstáculos y sumar puntos
**Historia:** Como jugador, quiero esquivar obstáculos y saber cuántos he superado.

1. Mientras la partida está activa, Flappy Kiro debe desplazar pares de tuberías de derecha a izquierda y generar nuevos pares con huecos alcanzables.
2. Cuando el fantasma supera por completo un par sin chocar, Flappy Kiro debe sumar exactamente un punto.
3. Si el fantasma toca una tubería o sale por el borde superior o inferior, Flappy Kiro debe terminar la partida sin sumar puntos después del choque.

## Requisito 3. Ver el resultado y volver a jugar
**Historia:** Como jugador, quiero ver mi puntuación y empezar otra partida sin recargar.

1. Cuando termina una partida, Flappy Kiro debe mostrar el puntaje final, detener los obstáculos e indicar cómo reiniciar.
2. Cuando el jugador elige reiniciar, Flappy Kiro debe limpiar los obstáculos, restablecer la posición del fantasma y poner el marcador en cero.

## Requisito 4. Apariencia retro
1. Flappy Kiro debe distinguir claramente el fantasma, el escenario, las tuberías y el marcador, tanto en escritorio como en una pantalla táctil vertical.
2. La diapositiva menciona `img/example-ui.png`; esa imagen de referencia no venía adjunta. La paleta y los detalles visuales quedan provisionales hasta recibirla.

## Fuera de alcance del laboratorio
Multijugador, registro de usuarios, servicios en la nube y publicación. Este primer paso no implementa el juego.
