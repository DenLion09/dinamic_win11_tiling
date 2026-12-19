# Dinamic Win11 Tiling

Acoplamiento de ventanas tipo Windows 11 para **KDE Plasma 6 / KWin 6 (Wayland)**.

Organiza tus ventanas en zonas con atajos de teclado, un selector visual de
diseños, arrastre a la parte superior de la pantalla y un asistente que te
ayuda a completar los huecos libres. Si conoces los *Snap Layouts* de
Windows 11, la idea es la misma, adaptada a Plasma.

> **Estado actual:** proyecto en desarrollo. La lógica de zonas ya funciona y
> está cubierta por pruebas, pero la interfaz de KWin y el instalador aún no
> están terminados, así que **todavía no se puede instalar**. Este documento
> describe cómo funcionará la aplicación cuando esté disponible.

## Qué podrás hacer

- **Elegir un diseño y acoplar la ventana activa** a una de sus zonas.
- **Arrastrar ventanas a la parte superior** para mostrar el selector y soltar
  sobre una zona.
- **Mover ventanas entre zonas** con `Super` + flechas, intercambiándolas
  automáticamente si el destino ya está ocupado.
- **Redimensionar una ventana acoplada** con `Super+Shift` + flechas o con
  `Super` + clic izquierdo y arrastrar, ajustando también a las ventanas
  vecinas.
- **Completar huecos con Snap Assist**: tras acoplar una ventana, se resaltan
  las zonas libres y se ofrecen otras ventanas abiertas para ocuparlas.
- **Conservar tu sitio al minimizar o maximizar**: la ventana recuerda la zona
  de la que venía y vuelve a ella si sigue libre.

## Requisitos

- KDE Plasma 6 con KWin 6.
- Sesión Wayland. El entorno de referencia del proyecto es Plasma 6.3.6 sobre
  Wayland, con una pantalla y panel inferior.

## Diseños disponibles

Hay siete diseños; cada uno divide el área útil de la pantalla (sin tapar el
panel) en zonas sin huecos ni solapes:

| Diseño | Distribución |
|---|---|
| Mitades | Dos mitades verticales iguales |
| Tercios | Tres columnas iguales |
| Izquierda ancha | 2/3 a la izquierda y dos tercios apilados a la derecha |
| Derecha ancha | Dos tercios apilados a la izquierda y 2/3 a la derecha |
| Cuadrantes | Cuatro cuadrantes iguales (2 × 2) |
| Filas | Mitad superior y mitad inferior |
| Foco | 25 % izquierda, 50 % centro y 25 % derecha |

Las zonas demasiado pequeñas para el tamaño mínimo de una ventana se muestran
atenuadas y no se pueden elegir.

## Uso y atajos

> Los atajos corresponden al comportamiento diseñado; pueden ajustarse en la
> configuración de KWin cuando la interfaz esté disponible.

### Abrir el selector de zonas

- **`Meta+Z`**: abre el selector de diseños para la ventana activa.
- **Pasar el cursor sobre el botón de maximizar**: tras una breve pausa, abre
  el mismo selector. Se cierra al salir del selector o del botón.
- **Arrastrar una ventana hacia la banda superior central**: el selector asoma
  y se despliega al acercar la ventana al borde. Las esquinas superiores siguen
  usando el tileo nativo de KWin.

Dentro del selector:

| Tecla | Acción |
|---|---|
| `←` / `→` | Cambiar de diseño |
| `↑` / `↓` / `Tab` | Pasar de una zona a otra |
| `1` … `7` | Elegir directamente un diseño |
| `Enter` / `Espacio` | Aplicar la zona seleccionada |
| `Esc` | Cerrar sin cambios |

### Mover e intercambiar ventanas

Con una ventana acoplada enfocada, usa **`Super` + flecha**:

- Si la zona de destino está libre, la ventana se mueve a ella.
- Si está ocupada por otra ventana y ambas caben en su nueva zona, **se
  intercambian**: la otra ocupa la zona que deja libre la primera.
- Si el destino está ocupado por varias ventanas que forman una partición
  limpia de la zona, **se intercambia la ventana con todo el bloque**
  conservando sus posiciones relativas (por ejemplo, `LEFT` contra `RIGHT`
  dividido en `TR`+`BR`: la primera pasa a `RIGHT` y las otras dos a `TL` y
  `BL`).
- Si la ocupación no es una partición limpia o alguna no cabe, se aplica la
  política de desalojo: la ventana enfocada ocupa el destino y las ventanas que
  lo solapaban vuelven a su tamaño flotante anterior.

### Redimensionar ventanas acopladas

- **`Super+Shift` + flecha**: la flecha indica hacia dónde crece la ventana
  enfocada. Las ventanas vecinas que tocan ese borde se ajustan para dejarle
  espacio, sin solaparse ni salirse de la pantalla. Si el paso llega a un
  límite, el borde implicado se resalta en rojo con un mensaje breve.
- **`Super` + clic y arrastrar**: redimensiona la ventana acoplada y
  sus vecinas en tiempo real, como en KWin normal pero manteniendo el diseño.
  Soltar guarda el nuevo tamaño; `Esc` cancela. En ventanas flotantes se
  mantiene el comportamiento nativo. Al llegar a un límite se muestra el mismo
  resaltado rojo y mensaje.

### Maximizar, minimizar y pantalla completa

- Al **minimizar** una ventana acoplada, su zona queda reservada. Si otra
  ventana ocupa esa zona mientras está minimizada, al restaurarla volverá como
  ventana flotante.
- Al **maximizar** o entrar en **pantalla completa**, la ventana recuerda su
  zona y vuelve a ella al salir si sigue disponible.
- Al **cerrar** una ventana, su zona queda libre; las demás no se recolocan
  automáticamente.

### Snap Assist y menú de huecos

Cuando acoplas una ventana por primera vez a una zona, tras un breve instante:

- Si es la **única ventana abierta** en ese escritorio y monitor, se abre el
  buscador de Plasma (KRunner) para lanzar la siguiente aplicación.
- Si hay **más ventanas abiertas**, se muestran las zonas vacías del diseño y,
  si hay candidatas, tarjetas con hasta seis ventanas para colocarlas en el
  siguiente hueco. Haz clic en una tarjeta o pulsa su número.
- El asistente se cierra con `Esc`, al hacer clic en una zona, al cambiar de
  ventana o de escritorio.

Solo se abren ventanas del escritorio actual y del mismo monitor. Los diálogos,
paneles, ventanas internas y ventanas no redimensionables quedan fuera.

## Personalización

La configuración se guardará en `kwinrc` (la pantalla de ajustes está
pendiente de implementar). Valores previstos:

| Opción | Valor por defecto | Qué hace |
|---|---|---|
| `snapGap` | `0` | Hueco en píxeles entre la ventana y el borde de su zona |
| `hoverEnabled` | `true` | Abrir el selector al pasar el cursor sobre maximizar |
| `hoverDelay` | — | Pausa necesaria antes de abrir por hover |
| `dragTopEnabled` | `true` | Activar el selector al arrastrar a la banda superior |
| `activationDistance` | — | Distancia a la que se despliega la barra completa |
| `snapAssist` | `true` | Mostrar el menú de huecos tras acoplar |
| `finderOnAlone` | `true` | Abrir KRunner al acoplar si es la única ventana abierta |
| `pickerColumns` | — | Número de columnas del selector |
| `resizeStep` | `5` | Paso de redimensionado con teclado, en % del área útil |
| `mouseResizeEnabled` | `true` | Permitir redimensionar ventanas acopladas con `Super` + arrastrar |
| `debugLog` | `false` | Escribir registros de depuración |

## Limitaciones conocidas

- No imita la agrupación visual de la barra de tareas de Windows 11.
- Las asignaciones de zonas no se conservan si se recarga el script: las
  ventanas se quedan donde están, pero dejan de estar registradas.
- Todavía no hay instalador ni paquete descargable.
- Si tienes instalado el script antiguo `win11-snap-overlay`, ambos usan
  `Meta+Z` y el atajo entrará en conflicto mientras los dos estén activos.

## Para desarrolladores y colaboradores

La especificación funcional y de diseño está en [`SRS.md`](SRS.md). La lógica
pura de geometría y decisiones vive en `contents/code/logic.js` y se prueba en
Node con `mise run test` (requiere [mise](https://mise.jdx.dev/) y Node
26.14.0, configurado en `mise.toml`).
