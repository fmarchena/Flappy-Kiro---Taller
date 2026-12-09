# Flappy Kiro: diseño técnico propuesto

## Arquitectura
Una página de HTML, CSS y JavaScript, sin dependencias en tiempo de ejecución. Dibujar el mundo en Canvas 2D con coordenadas lógicas constantes y ajustar su tamaño al área visible. Usar HTML fuera del lienzo para instrucciones, puntaje y el botón de reinicio.

### Responsabilidades
- **Entrada:** convertir Espacio y un toque en un único evento de impulso; ignorar pulsaciones repetidas.
- **Simulación:** mantener posición y velocidad del fantasma, tuberías, marcador y estado. Separar el avance del dibujo para poder probarlo sin depender del navegador.
- **Obstáculos:** avanzar cada par, generar el siguiente a distancia fija configurable y eliminar pares que salen del lienzo. Limitar altura y cambio de centro entre huecos.
- **Colisión y puntos:** comprobar primero choque del fantasma con rectángulos de tuberías y bordes del área. Si sigue vivo, marcar cada par superado como contabilizado y sumar una sola vez.
- **Presentación:** animar con requestAnimationFrame, adaptar el lienzo sin alterar la física y mantener visibles controles y marcador en móvil.

## Estados
`listo → jugando → fin → listo`. En `listo` se muestran los controles. Al recibir el primer impulso arranca la simulación. En `fin` se detiene la simulación y se muestra un botón para volver a `listo`. Al volver de otra pestaña, limitar el tiempo acumulado para evitar saltos de simulación.

## Comprobaciones antes de implementar
- Puede iniciarse y controlarse con teclado y toque.
- Cada par superado suma un punto, aunque se procese durante varios fotogramas.
- Un choque detiene el juego antes de sumar cualquier punto de ese mismo paso.
- Reiniciar restablece el marcador, las tuberías y la posición.
- Una pantalla vertical conserva el área de juego sin recortar el marcador.
- Usar `img/example-ui.png` como referencia visual y `app/assets/` como fuente de sprites y audio; el juego se implementará en `app/`.
