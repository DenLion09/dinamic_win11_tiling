# SRS — dinamic-win11-tiling

Registro de requisitos y decisiones de diseño para un script de KWin que
reproduce el tiling de Windows 11 (Snap Layouts, selector de zonas, Snap
Assist y huecos configurables) sobre Plasma 6 / KWin 6 Wayland.

- **Estado:** diseño validado por el usuario el 2026-12-19. Corte actual
  implementado y empaquetado para publicación (v1.0.0): lógica pura en
  `contents/code/logic.js` (51 tests en verde), overlay de UI en
  `contents/ui/main.qml` (picker `Meta+Z`, hover sobre maximizar, arrastre a
  banda superior, aplicación de snap con `planSnap`, Snap Assist/menú de
  huecos y decisión KRunner), transiciones de ventana `Super+flecha` con swap
  por defecto y bloque 1 ↔ N (§6.1/§6.4/R15), redimensionado con teclado
  `Super+Shift+flecha` (§6.5/R16), redimensionado con ratón en tiling
  (§6.6/R17) y aviso visual de límite `LimitHint` integrado en `main.qml`,
  componentes `LayoutCard.qml`/`AssistCard.qml`, configuración, metadata y
  scripts de instalación; el aprovisionamiento empaquetado para la KDE Store,
  el vigilante de restauración y el empaquetador `mise run package` quedan
  cubiertos por la suite (76 tests en total). Incluye mínimo por defecto
  `175 × 133 px` cuando falta `minFrame`, animación configurable con
  `animationsEnabled` y factor global de KDE, endurecimiento del vigilante y
  memoria por aplicación del último tamaño flotante válido (issue #25, §6.3).
  El selector, el hover, el
  arrastre y Snap Assist cubren la barra de acción (§6.2). Quedan diferidos a
  otra iteración las transiciones de pantalla completa, la reacción inmediata
  a cambios externos de geometría (R10) y el reajuste automático por cambio de
  geometría de pantalla (R11). Ver §9 y §10.
- **Fecha:** 2026-12-19
- **Proyecto:** `dinamic-win11-tiling`
- **Repositorio:** `~/trabajo/dinamic_win11_tiling`
- **Entorno de referencia:** Plasma 6.3.6 / KWin 6.3.6 Wayland, una pantalla
  1920×1080 (`eDP-1`), panel inferior. Área útil
  `Workspace.clientArea(KWin.MaximizeArea, screen, desktop)` = 1920×1033.

## 1. Objetivo y alcance

- Objetivo: ofrecer acoplamiento de ventanas por zonas tipo Windows 11 con
  overlay de selección, previsualización de geometría y Snap Assist.
- Referencia principal de comportamiento y geometría: script instalado
  `win11-snap-overlay` v1.12
  (`~/.local/share/kwin/scripts/win11-snap-overlay`). No se modifican ni se
  borran sus archivos; el script nuevo se instala con id independiente
  `dinamic-win11-tiling`.
- El overlay debe reutilizar el enfoque de zonas de `win11-snap-overlay`
  (fracciones del área útil, `zoneRect`, `unfitZones`, ocupación al 85 %,
  `cardGrid`/`cardOrigin`) pero con una máquina de estados explícita.
- La lógica pura debe vivir en `contents/code/logic.js` y tener pruebas en
  `tests/logic.test.mjs`; la UI y los servicios de KWin irán en
  `contents/ui/main.qml`.
- Fuera de alcance: reproducir la agrupación visual de la barra de tareas de
  Windows 11.

## 2. Restricciones y entorno

- Toolchain gestionada con **mise** (`mise.toml`, Node 26.14.0).
  Tareas: `mise run test`, `mise run install`, `mise run install-replace`,
  `mise run install-keep-native`, `mise run uninstall`.
- Dependencias de ejecución en el sistema del usuario, tanto en la
  instalación desde la KDE Store como con `mise run install`: KWin 6 /
  Plasma 6 y `bash`. El aprovisionamiento inicial desde `main.qml` usa solo
  APIs de KWin/Qt (`StandardPaths`, `QtCore.Settings`, `DBusCall`). Los
  ayudantes de `contents/tools/` usan `gdbus` (GLib) para consultar, liberar y
  restaurar los atajos nativos, limpiar las acciones propias del script y
  descargar/recargar con `org.kde.kwin.Scripting` (`unloadScript`,
  `isScriptLoaded`, `start`), y `systemctl --user` (systemd de usuario) para
  instalar/retirar el vigilante y ejecutar el arranque del aprovisionamiento
  empaquetado. `scripts/install.sh` requiere además `kwriteconfig6`
  (kde-cli-tools) para `kwinrc` y el respaldo; `native-arrows.sh` usa
  `kreadconfig6`/`kwriteconfig6` si están y tiene respaldos con `awk` para leer
  y borrar el INI. `qdbus6`/`dbus-send` dejan de usarse: la recarga se hace
  con `org.kde.kwin.Scripting.start` (o `unloadScript` + `start`) vía
  `gdbus`. `kpackagetool6` no es dependencia del script: la KCM/KPackage de
  Plasma instala el paquete. Si falta `gdbus`, la limpieza/restauración de
  atajos y el `reset-script` avisan y no se ejecutan; la toma de control
  inicial del flujo empaquetado sigue funcionando desde QML con `DBusCall`.
  Si `systemctl --user` no está disponible, se avisa por el diario: la toma
  de control desde QML funciona igual, pero el vigilante de limpieza no se
  instala y la restauración al desinstalar queda degradada (requiere
  `contents/tools/native-arrows.sh restore` del paquete instalado antes de
  eliminarlo o repetir la operación con systemd disponible).
- **Modelo de confianza y seguridad del vigilante:** el modelo de amenaza es
  la sesión KWin/Plasma del propio usuario, sin ejecución remota ni escalada
  de privilegios. El vigilante ejecuta una copia de los ayudantes en
  `${XDG_DATA_HOME:-$HOME/.local/share}/dinamic-win11-tiling/` (carpeta y
  archivos `0700`) para que siga operativo aunque se elimine el paquete; no se
  defiende frente a otro proceso que ya pueda escribir en los directorios
  XDG del mismo usuario, porque ese proceso ya controla la sesión. Antes de
  instalar/copiar los ayudantes se comprueba que el directorio y los dos
  archivos destino no sean enlaces simbólicos, que el directorio sea un
  directorio real si existe y que ambos pertenezcan al usuario efectivo; si
  la comprobación falla se avisa, se marca `watcher.ini` como `unsupported`
  y no se escriben unidades ni copias. Las unidades de servicio (vigilante y
  arranque efímero) fijan `NoNewPrivileges=yes`, `UMask=0077` y
  `PrivateTmp=yes`.
- **Matriz de compatibilidad (2026-12-21, prioridad 3 de la auditoría):**

  | Entorno | Estado |
  |---|---|
  | KDE Plasma 6.3.6 / KWin 6.3.6 sobre Wayland | Referencia y soportado (validado en sesión virtual y pruebas) |
  | Otras versiones de Plasma 6 / KWin 6 sobre Wayland | Esperado; no validado en vivo en esta iteración |
  | Plasma 5 / KWin 5 o sesión X11 | No soportado (el script usa Wayland/Plasma 6) |
  | Sin `systemd --user` | Degradado: sin vigilante automático; restauración manual con `native-arrows.sh restore` |
  | Sin `gdbus` | Degradado: los ayudantes de atajos fallan con aviso; el aprovisionamiento inicial de `main.qml` sigue |
  | Sin `bash` 4+ | No soportado por los ayudantes (usan arrays y `mapfile`) |
  | Sin `kwriteconfig6`/`kreadconfig6` | `install.sh` exige `kwriteconfig6`; `native-arrows.sh` tiene respaldo parcial con `awk`/INI |
  | Multimonitor con orígenes positivos/negativos, tamaños impares y pantallas pequeñas | Lógica cubierta con pruebas puras; escalado mixto/DPI fraccional pendiente de validación en vivo |
  | Idiomas distintos del español | No soportado aún: textos de UI/KCM y avisos solo en español, sin catálogos i18n (seguimiento pendiente) |
- Flujo gitflow: remoto `origin` en GitHub (`DenLion09/dinamic_win11_tiling`) y
  `gh` autenticado; ramas de trabajo `feature/*` desde `develop` y Pull
  Request hacia `develop`, sin commits en `main`/`develop`.
- APIs de KWin verificadas experimentalmente en este entorno:
  `window.frameGeometry` es escribible; `window.tile = null`;
  `window.setMaximize(false, false)`;
  señales `interactiveMoveResizeStarted` / `interactiveMoveResizeFinished`;
  `Workspace.clientArea(KWin.MaximizeArea, ...)`; invocación de atajos con
  `KGlobalAccel.invokeShortcut`. En scripts declarativos de KWin 6 no existe
  el global `callDBus`; las llamadas al bus de sesión se hacen con el tipo
  QML `DBusCall` de `org.kde.kwin` (verificado invocando
  `org.kde.krunner /App org.kde.krunner.App display`).
- Conflictos conocidos:
  - `win11-snap-overlay` usa `Meta+Z`. Mientras ambos scripts estén
    habilitados habrá conflicto de atajo. Confirmado (pregunta 5):
    `scripts/install.sh --replace-old` (tarea `mise run install-replace`)
    deshabilita el plugin antiguo sin borrar sus archivos y ejecuta
    `native-arrows.sh reset-legacy`, que neutraliza y da de baja sus acciones
    «Windows 11 Snap Overlay: *» en KGlobalAccel: con `Autoloading` sus
    atajos persistidos (`Esc`, `Return`, flechas, dígitos, `Meta+Z`) seguían
    capturándose aunque el plugin estuviera deshabilitado.
  - Existe un comportamiento observado en el overlay antiguo: abierto con
    `Meta+Z`, se cierra a los ~400 ms si el cursor no está sobre el botón o el
    popup. El FSM nuevo solo aplica `leaveElapsed` en `PICKER_HOVER`.
  - Conflicto con atajos nativos de KWin (decisión 2026-12-19, ampliada para
    la KDE Store el 2026-12-20): las acciones nativas `Window Quick Tile
    Left/Right/Top/Bottom` (`Meta+←/→/↑/↓`) y `Window to Previous/Next Screen`
    (`Meta+Shift+←/→`) ocupan las mismas secuencias que las transiciones
    `Super+flecha` (§6.1) y el resize `Super+Shift+flecha` (§6.5).
    KGlobalAccel rechaza registrar dos veces la misma secuencia: las acciones
    del script quedaban con clave vacía (`none`) en `kglobalshortcutsrc` y el
    teclado seguía ejecutando el tileo nativo. La toma de control libera por
    defecto esas seis acciones y guarda sus atajos previos en
    `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/native-arrow-shortcuts.ini`
    (grupo `[native-shortcuts]`, claves con guion bajo —p. ej.
    `Window_Quick_Tile_Left`— y valor `seq;seq` con las teclas de cada
    secuencia separadas por `:`; se sigue leyendo el antiguo
    `native-arrow-shortcuts.tsv` como respaldo heredado). La restauración se
    hace con el script ya descargado. `--keep-native-arrows` omite la toma de
    control (las direcciones en conflicto quedan sin atajo del script hasta
    reasignarlas en Sistema). `Super+Shift+↑/↓` no colisiona con atajos
    nativos. El tileo nativo por arrastre a bordes/esquinas, los botones de
    maximizar/restaurar y los métodos nativos de minimizar/fullscreen no se
    modifican.
  - Registro de atajos propios del script (corrección 2026-12-19): KGlobalAccel
    con `Autoloading` ignora la secuencia declarada por `ShortcutHandler` si
    ya existe una entrada persistida no *fresh* (`kglobalshortcutsrc`), por lo
    que un estado previo `none` dejaba permanentemente sin atajo a
    `Move window ←/↑/→/↓`, `Resize window ←/→`, `Show snap layouts` y las
    teclas transitorias de picker/Assist. `contents/tools/native-arrows.sh
    reset-script` da de baja esas acciones en `org.kde.kglobalaccel`
    (`unregister`) antes de recargar el script, y se fuerza `unloadScript` por
    D-Bus (`/Scripting`) esperando a que `isScriptLoaded` pase a falso. Así las
    acciones se registran de nuevo *fresh* con su secuencia declarada. En el
    flujo empaquetado, además, `main.qml` no instancia ningún `ShortcutHandler`
    hasta terminar la toma de control inicial (`shortcutsReady`), de modo que
    las acciones nacen *fresh* sin pasar por `none`; `install.sh` sigue
    repitiendo la limpieza en cada instalación de desarrollo (los atajos del
    script son fijos, no configurables desde el script).
  - Restauración al eliminar o desactivar fuera de `uninstall.sh` (corrección
    2026-12-19, ampliada el 2026-12-20): la eliminación desde Ajustes de KDE
    (`KPackage`/KCM) o el borrado directo de archivos no descarga el script
    ya cargado ni ejecuta `uninstall.sh`, dejando los atajos nativos liberados
    y `kwinrc` con `Enabled=true` huérfano. Por eso el paquete instala por sí
    mismo el vigilante de usuario de systemd `dinamic-win11-tiling-restore.path`
    + `.service`, que vigila únicamente el directorio del paquete y `kwinrc`
    (no todo `kwin/scripts`); al desaparecer el complemento o quedar
    `dinamic-win11-tilingEnabled=false`
    ejecuta `native-arrows.sh auto-restore` (descarga forzada, limpieza de
    acciones del script, restauración de atajos nativos, `Enabled=false` si
    faltan los archivos y retirada del vigilante y de los marcadores de
    aprovisionamiento). En la instalación desde la KDE Store el vigilante lo
    instala el propio script la primera vez que se carga: ver §9.3 y la
    decisión del 2026-12-20 en §11. Si el gestor de usuario de systemd no está
    disponible se emite un aviso por el diario; la toma de control de atajos
    desde QML sigue funcionando, pero la limpieza automática al desinstalar
    queda deshabilitada y requiere ejecutar
    `contents/tools/native-arrows.sh restore` del paquete instalado antes de
    eliminarlo.

## 3. Glosario

- **Área útil:** rectángulo de trabajo del monitor obtenido con
  `Workspace.clientArea(KWin.MaximizeArea, screen, desktop)`.
- **Ranura canónica:** rectángulo expresado en dozavos del área útil como
  `(gx, gy, gw, gh)`; es la identidad lógica de una zona.
- **Asignación (`assignment`):** registro de una ventana acoplada a una
  ranura.
- **`restoreRect`:** geometría flotante que tenía la ventana al entrar por
  primera vez en una ranura.
- **Tamaño flotante recordado (`remembered-size`):** último tamaño ancho ×
  alto válido de una ventana en estado flotante normal, guardado por identidad
  de aplicación en
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/remembered-geometry.ini`;
  no guarda posición ni pantalla y se reaplica al reabrir la ventana. Es
  independiente de `restoreRect` y de `rect`/`resized` de la ranura.
- **`lastSlot`:** ranura recordada tras maximizar o pasar a fullscreen.
- **Reserva minimizada:** asignación conservada mientras la ventana está
  minimizada, invisible para la ocupación.
- **Barra de acción:** mecanismo de selección (picker de layouts, hover sobre
  maximizar, arrastre a banda superior y Snap Assist) mediante el que se
  puede invocar `snapTo(S)`. Es un disparador global, no un estado de ventana.
- **Ranuras no aptas:** zonas más pequeñas que el tamaño mínimo de la
  ventana; se atenúan y no se pueden elegir. Si no se puede obtener el
  mínimo de la ventana (proveedor ausente, `null` o dimensiones inválidas),
  se usa el mínimo por defecto de marco completo `175 × 133 px` y se registra
  un aviso, de modo que la comprobación falla cerrada.

## 4. Catálogo de layouts y ranuras canónicas

### 4.1 Layouts

Siete layouts, cada uno tesela el cuadrado unidad sin huecos ni solapes:

1. `halves`: mitades izquierda/derecha.
2. `thirds`: tercios izquierdo/centro/derecho.
3. `leftWide`: 2/3 izquierda + dos tercios verticales a la derecha.
4. `rightWide`: espejo de `leftWide`.
5. `quarters`: cuatro cuadrantes.
6. `rows`: fila superior y fila inferior.
7. `focus`: 25 % izquierda + 50 % centro + 25 % derecha.

Cada zona se define con fracciones `{fx, fy, fw, fh}`; todas las fracciones
del catálogo son múltiplos de 1/12.

### 4.2 Las 20 ranuras canónicas

Una ranura guarda `(gx, gy, gw, gh)` en dozavos. Varias zonas de distintos
layouts pueden normalizarse a la misma ranura. La geometría en píxeles se
calcula siempre con `zoneRect` a partir de esas fracciones.

| Ranura | `(gx,gy,gw,gh)` | Origen (layout/zona) |
|---|---|---|
| `Lhalf` | `(0,0,6,12)` | halves/left |
| `Lthird` | `(0,0,4,12)` | thirds/left |
| `Cthird` | `(4,0,4,12)` | thirds/center |
| `Rthird` | `(8,0,4,12)` | thirds/right |
| `Lwide` | `(0,0,8,12)` | leftWide/left |
| `RtopThird` | `(8,0,4,6)` | leftWide/topRight |
| `RbottomThird` | `(8,6,4,6)` | leftWide/bottomRight |
| `Rwide` | `(4,0,8,12)` | rightWide/right |
| `LtopThird` | `(0,0,4,6)` | rightWide/topLeft |
| `LbottomThird` | `(0,6,4,6)` | rightWide/bottomLeft |
| `Rhalf` | `(6,0,6,12)` | halves/right |
| `TL` | `(0,0,6,6)` | quarters/topLeft |
| `TR` | `(6,0,6,6)` | quarters/topRight |
| `BL` | `(0,6,6,6)` | quarters/bottomLeft |
| `BR` | `(6,6,6,6)` | quarters/bottomRight |
| `Top` | `(0,0,12,6)` | rows/top |
| `Bottom` | `(0,6,12,6)` | rows/bottom |
| `Lquarter` | `(0,0,3,12)` | focus/left |
| `Cwide` | `(3,0,6,12)` | focus/center |
| `Rquarter` | `(9,0,3,12)` | focus/right |

### 4.3 Geometría

- `zoneRect(area, zone, gap)` redondea primero los bordes en píxeles (`x1`,
  `x2`) y luego aplica el hueco `gap` por dentro de cada borde, de modo que
  zonas adyacentes quedan alineadas al píxel y no se solapan incluso en
  tamaños impares.
- `zoneRectIn(...)` usa las mismas fracciones para el mini-diagrama de las
  tarjetas.
- `cardGrid` / `cardOrigin` calculan columnas, filas y origen de una fila
  incompleta centrada; dibujo y hit-testing usan la misma función.
- `unfitZones` devuelve las zonas que no cumplen el tamaño mínimo de la
  ventana.
- `cycleZone` (usado por la navegación del selector) avanza/retrocede con salto
  circular saltando zonas no aptas.

## 5. FSM de la interfaz (overlay)

### 5.1 Estados y transiciones

Un único campo de estado (`uiState` en `main.qml`, para no colisionar con
la propiedad `state` de `Item`) y una función `dispatch(event, payload)`.
Todos los estados son exclusivos.

```mermaid
stateDiagram-v2
    [*] --> IDLE

    IDLE --> HOVER_PENDING: pointer sobre botón maximizar<br/>[hoverEnabled && ventana snappable]
    HOVER_PENDING --> HOVER_PENDING: pointer sigue dentro del botón
    HOVER_PENDING --> IDLE: pointer sale del botón / ventana desaparece
    HOVER_PENDING --> PICKER_HOVER: dwellElapsed<br/>[pointer sigue en el botón]
    HOVER_PENDING --> PICKER_SHORTCUT: Meta+Z<br/>[ventana activa snappable]
    HOVER_PENDING --> DRAG_RETRACTED: moveStarted(W)

    IDLE --> PICKER_SHORTCUT: Meta+Z<br/>[ventana activa snappable]
    IDLE --> DRAG_RETRACTED: moveStarted(W)<br/>[W.move && W.resizeable]

    PICKER_SHORTCUT --> PICKER_SHORTCUT: hover zona / Left Right / Up Down Tab / 1..7
    PICKER_SHORTCUT --> POST_SNAP: click zona / Enter / Space<br/>[selección válida y cabe]
    PICKER_SHORTCUT --> IDLE: Esc / Meta+Z / activeWindowChanged<br/>/ ventana cerrada / cambio escritorio-pantalla

    PICKER_HOVER --> PICKER_HOVER: hover zona / teclas<br/>/ pointer dentro de popup o botón
    PICKER_HOVER --> POST_SNAP: click zona / Enter / Space<br/>[selección válida y cabe]
    PICKER_HOVER --> IDLE: Esc / Meta+Z / leaveElapsed [fuera de popup y botón]<br/>/ activeWindowChanged / ventana cerrada

    DRAG_RETRACTED --> DRAG_PEEKING: dragTick<br/>[en banda superior && dragTopEnabled]
    DRAG_RETRACTED --> DRAG_RETRACTED: dragTick [fuera de banda]
    DRAG_RETRACTED --> IDLE: moveFinished / move termina / ventana cerrada
    DRAG_RETRACTED --> DRAG_RETRACTED: screensChanged / currentDesktopChanged [retarget]

    DRAG_PEEKING --> DRAG_FULL: dragTick<br/>[en banda && y - areaY < showDistance]
    DRAG_PEEKING --> DRAG_PEEKING: dragTick [en banda, aún poco profundo]
    DRAG_PEEKING --> DRAG_RETRACTED: dragTick [fuera de banda]
    DRAG_PEEKING --> IDLE: moveFinished / move termina / ventana cerrada
    DRAG_PEEKING --> DRAG_RETRACTED: screensChanged / currentDesktopChanged [retarget]

    DRAG_FULL --> DRAG_FULL: dragTick sobre tarjeta<br/>[setSelection o clearSelection]
    DRAG_FULL --> DRAG_PEEKING: dragTick<br/>[en banda && !profundo && !sobre popup]
    DRAG_FULL --> DRAG_RETRACTED: dragTick<br/>[!en banda && !sobre popup]
    DRAG_FULL --> POST_SNAP: moveFinished<br/>[highlightedZone != ""]
    DRAG_FULL --> IDLE: moveFinished [sin zona] / move termina / ventana cerrada
    DRAG_FULL --> DRAG_RETRACTED: screensChanged / currentDesktopChanged [retarget]

    POST_SNAP --> ASSIST: settleElapsed<br/>[hay más de una ventana abierta && hay zonas vacías && snapAssist]<br/>abrir menú de huecos (gaps)
    POST_SNAP --> IDLE: settleElapsed [ventana única]<br/>abrir buscador de Plasma (KRunner)
    POST_SNAP --> IDLE: settleElapsed [sin huecos o snapAssist off]<br/>/ Esc / ventana cerrada / cambio escritorio-pantalla
    POST_SNAP --> PICKER_SHORTCUT: Meta+Z [cancelar settle]
    POST_SNAP --> DRAG_RETRACTED: moveStarted(W) [cancelar settle]

    ASSIST --> POST_SNAP: click tarjeta / dígito n<br/>[colocar en primera zona vacía]
    ASSIST --> ASSIST: candidata cerrada / placementFailed<br/>[quedan candidatas]
    ASSIST --> IDLE: Esc / click en zona / activeWindowChanged<br/>/ snappedWindow cerrada / sin huecos / snapAssist off
    ASSIST --> PICKER_SHORTCUT: Meta+Z [cerrar assist]
    ASSIST --> DRAG_RETRACTED: moveStarted(W) [cerrar assist]
```

### 5.2 Transiciones globales

| Evento | Estados afectados | Acción | Destino |
|---|---|---|---|
| `Meta+Z` | `PICKER_SHORTCUT`, `PICKER_HOVER` | toggle: cerrar picker | `IDLE` |
| `Meta+Z` | `HOVER_PENDING`, `POST_SNAP`, `ASSIST` | cancelar timers/assist, abrir picker de ventana activa | `PICKER_SHORTCUT` |
| `Meta+Z` | `DRAG_*` | ignorado | mismo estado |
| `moveStarted(W)` | cualquier estado salvo `DRAG_*` | cerrar picker/assist, cancelar settle, iniciar drag (solo gesto de movimiento) | `DRAG_RETRACTED` |
| `resizeStarted(W)` | cualquier estado | cerrar picker/assist/timers; iniciar resize de tiling si `W` está `ZONED` y `mouseResizeEnabled`; no entra en `DRAG_*` | `IDLE` |
| `screensChanged` / `currentDesktopChanged` | `DRAG_*` | retarget, limpiar selección | `DRAG_RETRACTED` |
| `screensChanged` / `currentDesktopChanged` | resto salvo `IDLE` | cerrar overlay y cancelar timers | `IDLE` |
| `windowRemoved(W)` | `HOVER_PENDING` si `W == hoverWindow` | limpiar hover | `IDLE` |
| `windowRemoved(W)` | picker si `W == pickerWindow` | cerrar picker | `IDLE` |
| `windowRemoved(W)` | drag si `W == dragWindow` | reset drag | `IDLE` |
| `windowRemoved(W)` | `ASSIST` si es candidata | refrescar lista; si no quedan, cerrar | `ASSIST` o `IDLE` |
| `windowRemoved(W)` | `POST_SNAP`/`ASSIST` si `W == lastSnap.window` | cancelar/cerrar assist | `IDLE` |
| `configChanged` | `ASSIST`/`POST_SNAP` si se desactiva `snapAssist` | cerrar assist / cancelar settle | `IDLE` |
| `configChanged` | `PICKER_*` | reajustar tamaño del popup | mismo estado |

### 5.3 Invariantes por estado

- **`IDLE`:** overlay oculto, sin selección, sin timers de dwell/leave/assist.
  Las escrituras pendientes de geometría pueden seguir en segundo plano.
- **`HOVER_PENDING`:** `hoverWindow != null`, timer de permanencia activo,
  overlay oculto.
- **`PICKER_SHORTCUT` / `PICKER_HOVER`:** `pickerWindow != null`, overlay
  visible, selección inicial en primera zona válida del primer layout, assist
  cerrado. Solo `PICKER_HOVER` tiene timer de salida del cursor.
- **`DRAG_*`:** `dragWindow != null`, `dragWindow.move == true`, picker y
  assist cerrados, overlay visible. `DRAG_RETRACTED` sin selección;
  `DRAG_PEEKING` solo asomo; `DRAG_FULL` permite selección.
- **`POST_SNAP`:** overlay oculto, `lastSnap` guardado, timer de asentamiento
  activo.
- **`ASSIST`:** overlay de Snap Assist visible, `lastSnap` válido, `assistZones`
  no vacío, `assistWindows` puede estar vacío (modo menú de huecos), picker y
  drag inactivos.

### 5.4 Disparadores, teclado y Snap Assist

- **`Meta+Z`:** abre el selector anclado bajo el botón de maximizar. Solo se
  cierra con `Esc`, selección, cambio de ventana/escritorio o cierre de
  ventana; el origen `shortcut` no se cierra por salida del cursor.
- **Hover en maximizar:** polling del cursor cada 50 ms; rectángulo del botón
  con heurística de decoración (servidor: `derecha - 50*scale`, ancho
  `24*scale`; CSD: franja equivalente de 40 px de alto). Tras permanencia
  (`hoverDelay`) abre en `PICKER_HOVER`. Solo este origen se cierra al salir
  del botón/popup.
- **Input del selector:** el `PlasmaCore.Dialog` del picker debe recibir
  clics (`outputOnly: false`). En `libplasma` Plasma/6.3, `outputOnly: true`
  añade `Qt::WindowTransparentForInput` en Wayland (además de la forma de
  input vacía en X11), por lo que el popup se dibuja pero los clics lo
  atraviesan y `LayoutCard` no recibe `onClicked`. Además, KWin no descarta
  ventanas internas por `Qt::WindowTransparentForInput`
  (`InternalWindow::hitTest` solo mira la máscara y la propiedad `outputOnly`
  del `QWindow`), y todas las ventanas internas comparten `OverlayLayer`: un
  overlay auxiliar por encima del selector le roba hover y clic. Por eso
  `previewOverlay` y `limitHintOverlay` son `PlasmaCore.Dialog` con
  `type: OnScreenDisplay`, `location: Desktop`, `backgroundHints: NoBackground`
  y `outputOnly: true`; el picker queda sin `Qt::Popup` ni overlays que
  intercepten el puntero.
- **Arrastre a banda superior:** solo para gestos de movimiento
  (`mode = move`), no para resize. Polling cada 16 ms al iniciar
  `interactiveMoveResizeStarted`. Banda superior centrada y acotada en ancho
  para no pisar el tileo nativo de KWin en las esquinas. Fases: asomo y barra
  completa. Al soltar se aplica el snap aunque KWin haya maximizado o tileado
  en paralelo.
- **Resize con ratón:** `Super` + clic y arrastrar (`mode = resize`; cubre el
  botón configurado para redimensionar, por defecto clic derecho) sobre una
  ventana `ZONED` sigue el flujo de la sección 6.6: cierra picker/assist, ajusta
  foco y adyacentes en tiempo real, no entra en `DRAG_*` y no dispara Snap
  Assist.
- **Teclado del selector:** `Left`/`Right` cambian de layout; `Up`/`Down`/`Tab`
  cambian de zona (saltando no aptas); `1..7` eligen layout directamente;
  `Enter`/`Space` aplican; `Esc` cierra. Los atajos de teclas sueltas se
  registran dinámicamente solo mientras el overlay está abierto.
- **Navegación de zonas:** `cycleZone` avanza/retrocede con salto circular
  saltando zonas no aptas.

#### Snap Assist y menú de huecos (gaps)

- Tras un snap se reúnen rectángulos de ventanas visibles del mismo monitor y
  escritorio.
- Una zona está ocupada si alguna ventana no minimizada cubre ≥ 85 % de su
  área (`zoneOccupied`). Las que no, son `emptyZones` (huecos).
- El menú de huecos es el modo ampliado de `ASSIST`: se muestra siempre que,
  tras acoplar a una zona, haya más de una ventana abierta y existan
  `emptyZones` (aunque no haya candidatas). Si no hay candidatas, muestra solo
  los huecos resaltados; si las hay, añade sus tarjetas.
- Candidatas: hasta 6 ventanas del mismo monitor/escritorio, elegibles
  (`normalWindow`, no fullscreen, no minimizada, redimensionable), no
  `skipTaskbar`, distintas de la última acoplada, no colocadas ya por Assist,
  no excluidas y que no ocupen ya ninguna zona del layout activo.
- Las tarjetas se muestran en la primera zona vacía; al hacer clic o pulsar su
  dígito se ejecuta `resolveSnap(candidata, primeraZona, {activate:false})`.
  Después se recalcula: si quedan zonas vacías y candidatas, las tarjetas
  pasan a la siguiente; si se acaban las candidatas pero quedan huecos, el
  menú sigue mostrando solo los huecos; si no quedan huecos, se cierra.
- Cada hueco vacío se resalta con una forma que aplica un margen interno
  uniforme configurable `assistZonePadding` (6 px por defecto, rango 0–24,
  `Logic.insetRect`). El inset es solo visual: `emptyZones`, `zoneRect`,
  `planSnap`, `planResize`, `snapGap` y la geometría real de acople conservan
  el rectángulo exacto de la ranura, y las tarjetas siguen ancladas al
  rectángulo exacto de la primera zona vacía. La ventana de la forma y su
  `MouseArea` usan el rectángulo con inset, de modo que el área clicable
  coincide con la forma y un clic en el margen no captura ni descarta el
  asistente.
- Se cierra con `Esc`, clic en zona resaltada, cambio de ventana activa,
  cierre de la ventana acoplada o cambio de escritorio/pantalla.

### 5.5 Decisión tras acoplar: buscador de Plasma o menú de huecos

Al completarse el **primer acople** de una ventana a una zona (paso desde
`FLOATING` o `MAXIMIZED` a `ZONED`; nunca al maximizar, entrar en
`FULLSCREEN` o minimizar), tras el asentamiento de `POST_SNAP` se evalúa el
número de ventanas abiertas. Definiciones confirmadas: «buscador de Plasma»
es **KRunner** y «menú de gaps» es el **menú de huecos** (`ASSIST`, sección
5.4).

- **Ventana única:** si la ventana acoplada es la única ventana abierta, no hay
  nada que colocar en los huecos. Se abre KRunner para permitir lanzar la
  siguiente aplicación, y la UI vuelve a `IDLE`. La invocación se hace con
  el tipo QML `DBusCall` de `org.kde.kwin` sobre
  `org.kde.krunner` / `/App` / `org.kde.krunner.App` / `display` (o
  `toggleDisplay` si ya está visible); los scripts declarativos de KWin 6 no
  exponen `callDBus`. KRunner no es una ventana de usuario
  para el tiling: no cuenta en la ocupación, no es candidata y no altera
  asignaciones ni `lastSnap`.
- **Hay otras ventanas abiertas:** se abre el menú de huecos (`ASSIST`,
  sección 5.4): muestra las zonas vacías del layout activo y las tarjetas de
  candidatas que existan. Si no hay huecos o `snapAssist` está desactivado, no
  se abre nada y queda `IDLE`.
- **Ámbito del conteo (confirmado):** únicamente ventanas de usuario del
  escritorio actual y del mismo monitor que la ventana acoplada, incluyendo la
  propia acoplada; las minimizadas siguen siendo ventanas abiertas; se excluyen
  los overlays propios, docks/paneles, el escritorio, ventanas de otros
  monitores/escritorios y ventanas internas de utilidades (KRunner, OSD, etc.).
- **Solo primer acople (confirmado):** la decisión se dispara únicamente cuando
  la ventana pasa a `ZONED` desde `FLOATING` o `MAXIMIZED` (picker, banda
  superior, `snapTo` o transición directa). **No dispara** en transiciones
  `ZONED → ZONED`, swaps (6.4), `snapTo` de una ventana ya `ZONED`,
  redimensionado (6.5/6.6), restauración de una ventana minimizada ni
  `FULLSCREEN`.
- **Configuración:** `finderOnAlone` (por defecto `true`) controla la apertura
  de KRunner cuando la ventana es la única abierta. Si se desactiva, esa
  situación vuelve directamente a `IDLE`.

## 6. FSM de ventana en zonas

Este es el modelo corregido: sin contenedor/caja `ZONAS`; las zonas son
estados de primer nivel. La lista de transiciones directas sustituye la
escalera anterior de 20 ranuras (`Lhalf → Lthird → Lwide → Lquarter → ...`).

```mermaid
stateDiagram-v2
    [*] --> FLOATING

    FLOATING --> LEFT
    FLOATING --> RIGHT
    FLOATING --> MAXIMIZED
    FLOATING --> MINIMIZED

    MAXIMIZED --> TOP
    MAXIMIZED --> LEFT
    MAXIMIZED --> RIGHT
    MAXIMIZED --> FLOATING: restaurar por Super+↓ o método nativo

    TOP --> TL
    TOP --> TR
    TOP --> MAXIMIZED
    TOP --> BOTTOM

    BOTTOM --> BL
    BOTTOM --> BR
    BOTTOM --> TOP
    BOTTOM --> FLOATING

    TL --> TOP
    TL --> LEFT
    TL --> TR
    TL --> BL

    LEFT --> TL
    LEFT --> BL
    LEFT --> RIGHT

    BL --> BOTTOM
    BL --> LEFT
    BL --> TL
    BL --> BR

    TR --> TOP
    TR --> RIGHT
    TR --> TL
    TR --> BR

    RIGHT --> TR
    RIGHT --> BR
    RIGHT --> LEFT

    BR --> BOTTOM
    BR --> RIGHT
    BR --> TR
    BR --> BL

    FLOATING --> FULLSCREEN: fullscreen
    MAXIMIZED --> FULLSCREEN: fullscreen
    LEFT --> FULLSCREEN
    RIGHT --> FULLSCREEN
    TOP --> FULLSCREEN
    BOTTOM --> FULLSCREEN
    TL --> FULLSCREEN
    TR --> FULLSCREEN
    BL --> FULLSCREEN
    BR --> FULLSCREEN
    FULLSCREEN --> FLOATING: salir por método nativo [estado previo o FLOATING]

    MINIMIZED --> FLOATING: restaurar por método nativo
```

### 6.1 Transiciones directas

`Super+flecha` ejecuta la transición directa desde el estado de la ventana
enfocada. La flecha indica la dirección: `←` izquierda, `→` derecha, `↑`
arriba y `↓` abajo. La tabla es direccional por estado:

| Estado | `←` | `→` | `↑` | `↓` |
|---|---|---|---|---|
| `FLOATING` | `LEFT` | `RIGHT` | `MAXIMIZED` | `MINIMIZED` |
| `MAXIMIZED` | `LEFT` | `RIGHT` | `TOP` | `FLOATING` (restaurar) |
| `LEFT` | — | `RIGHT` | `TL` | `BL` |
| `RIGHT` | `LEFT` | — | `TR` | `BR` |
| `TOP` | `TL` | `TR` | `MAXIMIZED` | `BOTTOM` |
| `BOTTOM` | `BL` | `BR` | `TOP` | `FLOATING` (desacoplar) |
| `TL` | `LEFT` | `TR` | `TOP` | `BL` |
| `TR` | `TL` | `RIGHT` | `TOP` | `BR` |
| `BL` | `LEFT` | `BR` | `TL` | `BOTTOM` |
| `BR` | `BL` | `RIGHT` | `TR` | `BOTTOM` |
| ranura no básica (§6.2) | — | — | `MAXIMIZED` | `FLOATING` (desacoplar) |

- `—` es `no-op`: la combinación no tiene transición y no cambia nada.
- Las celdas `MAXIMIZED`, `FLOATING` y `MINIMIZED` son acciones de estado
  (maximizar, restaurar/desacoplar o minimizar) y no snaps a una ranura.
- `FLOATING` cubre las transiciones del diagrama §6 mediante `Super+flecha`:
  `LEFT`/`RIGHT` son snaps a las mitades, `↑` maximiza y `↓` minimiza.
- Las 12 ranuras no básicas (§6.2) solo tienen las salidas globales:
  `Super+↑` maximiza y `Super+↓` desacopla a `FLOATING` (R6).
- Destino de ranura ocupado: se resuelve con el swap 1-a-1 o de bloque y el
  fallback R4 por defecto (§6.4/R15), nunca con un modificador adicional.

> **Nota (2026-12-19, resuelta):** la tabla anterior listaba `TR → TOP, RIGHT`
> sin `Super+↓` y `TL → TOP, LEFT` sin `Super+→`, mientras que el ejemplo
> canónico de §6.4 usaba `Super+↓` en `TR` como intercambio `TR ↔ BR`. La
> pregunta §12.1 se resolvió completando el grafo con las flechas faltantes
> entre cuadrantes y mitades; el ejemplo de §6.4 es ahora la regla general de
> destino ocupado. Ver §11 y §12.

**Disparadores de retorno a `FLOATING` (confirmado):**

- `MAXIMIZED → FLOATING`: `Super+↓` (transición del script) y los métodos
  tradicionales nativos de KWin (doble clic en la barra de título, botón
  restaurar, arrastrar la ventana, atajos nativos de restaurar). Si la ventana
  tenía una asignación suspendida, `Super+↓` la retira y restaura su
  `restoreRect` (R6).
- `MINIMIZED → FLOATING` y `FULLSCREEN → FLOATING`: solo los métodos
  tradicionales nativos de KWin (barra de tareas, Alt+Tab, botón o atajo nativo
  correspondiente); el script no añade atajos propios para estas dos salidas.

### 6.2 Barra de acción (transición global)

La barra de acción (picker de layouts, hover/atajo, arrastre a banda superior
y Snap Assist) es ortogonal al grafo directo:

- Desde `FLOATING`, `MAXIMIZED` o cualquier zona, `snapTo(S)` puede llevar a
  **cualquiera de las 20 ranuras canónicas** de la sección 4.2.
- Esto incluye las 12 ranuras que no participan en el grafo directo:
  `Lthird`, `Lwide`, `Lquarter`, `Rthird`, `Rwide`, `Rquarter`, `Cthird`,
  `Cwide`, `LtopThird`, `LbottomThird`, `RtopThird`, `RbottomThird`.
- Si el destino está ocupado, se resuelve con R4 (libre, misma ranura, swap o
  evict). Si no cumple el tamaño mínimo de la ventana, se rechaza sin cambios;
  si el mínimo no está disponible o es inválido, se aplica el mínimo por
  defecto `175 × 133 px` (con aviso en la UI).
- Desde esas 12 ranuras también aplican las salidas globales: desacoplar a
  `FLOATING`, maximizar, minimizar (reserva) y fullscreen.

### 6.3 Fullscreen y minimizado

- **Fullscreen:** entra desde cualquier estado acoplable; al salir (solo por
  métodos tradicionales nativos de KWin, sin atajos propios del script) vuelve
  al estado previo (`MAXIMIZED` o la ranura de origen) si sigue siendo válido;
  si no, a `FLOATING`.
- **Minimizado:** desde una zona o maximizado conserva la ranura/estado como
  reserva; al restaurar (solo por métodos tradicionales nativos de KWin, sin
  atajos propios del script) vuelve a su ranura si sigue libre y, si fue
  robada, pasa a `FLOATING`. Al minimizar no ocupa hueco para Snap Assist. La
  reserva nunca deja la zona inutilizable para otras ventanas: no cuenta como
  ocupación y cualquier snap que use esa ranura la desplaza (R8).
- **Restaurar una maximizada/fullscreen minimizada:** si una ventana
  maximizada o en fullscreen se minimiza y luego se restaura, conserva el
  estado suspendido y no recibe geometría de ranura mientras siga maximizada o
  en fullscreen. La asignación solo se reengancha o se retira cuando la
  ventana deja de estar suspendida (R7). Si al reenganchar `lastSlot` hay una
  reserva minimizada que lo solapa, la reserva se desplaza y elimina (la
  minimizada sigue minimizada y sin geometría), de modo que nunca quedan dos
  asignaciones sobre la misma ranura (R3/R8).

#### Tamaño flotante recordado por aplicación (issue #25)

- **Independencia de `restoreRect` y `rect`/`resized`:** `restoreRect` sigue
  siendo la geometría flotante previa al primer acople y se restaura al
  desacoplar (R5/R6). La memoria de tamaño flotante por aplicación es aparte y
  no altera la persistencia de una ventana redimensionada dentro de una ranura
  (`rect` + `resized: true`, §6.5/6.6).
- **Mecanismo KWin/QML investigado:** KWin 6 no persiste la geometría de una
  ventana entre cierre y reapertura; su `PlacementTracker` mantiene la memoria
  en RAM por escritorio y la descarta en `windowRemoved`. La API QML de
  `KWin::Window` expone `frameGeometry`, `maximizeMode`, `fullScreen`,
  `minimized`, `tile`, `desktopFileName`, `resourceClass`, `resourceName`,
  `frameGeometryChanged`, `interactiveMoveResizeFinished` y `closed`, pero no
  una señal previa al cierre ni un hook para interceptar el guardado de la
  aplicación. En Wayland el cierre puede iniciarlo la propia aplicación (por
  ejemplo su botón CSD) y muchas aplicaciones KDE escriben su tamaño en su
  propio `*staterc` al cerrarse (`KWindowConfig::saveWindowSize`). Por eso el
  script no puede impedir esa escritura de la app, pero mantiene su propia
  memoria autoritativa y la reaplica al abrir la ventana para que el tamaño de
  la ranura no sea el efectivo.
- **Clave e identidad:** la clave es por aplicación (`desktopFileName` si es
  válido, con respaldo en `resourceClass` o `resourceName`) y solo se guarda
  `{width, height}` redondeado. El estado se persiste como mapa JSON (clave
  `sizes`, categoría `remembered-size`) en
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/remembered-geometry.ini`,
  sobrevive a recargas del script y no guarda posición, pantalla ni escritorio.
  Entradas con claves o dimensiones inválidas se ignoran al cargar y al
  serializar.
- **Captura/actualización:** solo se captura un rectángulo válido cuando la
  ventana está en estado flotante normal de usuario: viva, `normalWindow`, no
  minimizada, sin `maximizeMode`, no fullscreen, no tileada nativamente, sin
  asignación (`ZONED`) ni asignación suspendida o reserva minimizada, y sin
  escrituras pendientes/reafirmación R13 ni sesión de resize de tiling activa.
  Se captura la geometría flotante antes de acoplar (`applySnap`, previa a
  crear la asignación), al terminar un movimiento/redimensionado interactivo
  del usuario (`interactiveMoveResizeFinished`) que deje la ventana flotante,
  y como tamaño inicial cuando una ventana flotante normal sin entrada previa
  se estabiliza. Las geometrías de `ZONED`, animaciones, reafirmación R13,
  `writeResizeGeometry`, `MAXIMIZED`, `FULLSCREEN`, minimizadas/suspendidas y
  el fallback de `restoreRect` de R5 nunca se capturan.
- **Olvido y actualización:** cerrar una ventana no borra su entrada, de modo
  que si se cierra estando en un hueco, maximizada o en fullscreen se conserva
  el último tamaño flotante válido. La entrada se sustituye cuando se captura
  un tamaño flotante normal válido posterior; un tamaño inválido o una lectura
  corrupta se descartan sin sobrescribir la memoria con la ranura.
- **Reaplicación al abrir:** al añadir una ventana (`windowAdded`) o al
  volver de minimizada/suspendida como flotante se encola una comprobación con
  temporizador de 50 ms; tras ~150 ms (3 ticks, con timeout de 40 ticks) si la
  ventana sigue siendo flotante normal y no está acoplada, maximizada,
  fullscreen, minimizada ni tileada nativamente, se calcula
  `rememberedWindowRect(current, remembered, area, minFrame)` (solo ancho ×
  alto; conserva la posición que dio KWin, la recorta al área útil de la
  pantalla actual y respeta el tamaño mínimo) y se aplica con
  `writeSnapGeometry(window, target, 3, false)` (tres pasadas R13 en ~200 ms)
  para ganar la carrera a la restauración inicial de la aplicación. Si la
  ventana se abre maximizada, fullscreen, minimizada o ya acoplada, no se
  escribe ni se captura nada. Si no existe entrada para la aplicación, se
  guarda su tamaño flotante normal actual como referencia para futuras
  reaperturas. Las ventanas ya abiertas al recargar el script no se
  redimensionan: solo se carga el estado persistido.

### 6.4 Intercambio de ventanas por defecto

El intercambio de ventanas forma parte del mismo flujo de transiciones y se
ejecuta con la **misma tecla de transición**, sin modificador adicional
(nada de `Super+Shift+...`).

- **Regla general:** si una transición directa desde la zona `A` (ocupada por
  la ventana enfocada `W`) apunta a una zona `B` ocupada por otra ventana `X`,
  el resultado es el intercambio `W ↔ X`: `W → B` y `X → A`. El intercambio
  tiene prioridad sobre la transición normal (no se colapsa a `RIGHT`, no se
  evicta) y es simétrico.
- **Ejemplo canónico:** con `W` en `TR` (enfocada) y `X` en `BR`, `Super+↓`
  intercambia `TR` y `BR` en lugar de cambiar a `RIGHT`; `Super+↑` desde `BR`
  hace el intercambio inverso. El grafo completado de §6.1 incluye
  `TR ↓ → BR` y `BR ↑ → TR` como transiciones normales, por lo que este
  ejemplo no es una excepción: es la regla general de destino ocupado.
- **Cobertura:** aplica a todos los pares de zonas adyacentes o relacionadas
  por el flujo de transiciones que puedan estar ocupadas simultáneamente
  (`TR ↔ BR`, `TL ↔ BL`, `TL ↔ TR`, `BL ↔ BR`, `LEFT ↔ RIGHT`,
  `TOP ↔ BOTTOM` y cualquier otro par alcanzado por la sección 6.1) y a todas
  las combinaciones de ocupación, en cualquier dirección y lado de la
  pantalla.
- **Condiciones (swap 1-a-1):** ambas ventanas deben ser elegibles (R1), estar
  en la misma pantalla/escritorio y no minimizadas; el destino debe tener un
  único ocupante visible `X` y ambas ventanas deben caber en la ranura que
  reciben. Cada una conserva su `restoreRect` (R5); las geometrías se reafirman
  con R13.
- **Destino libre:** si `B` no está ocupada, se aplica la transición normal.
- **Ámbito:** la planificación de snap y de intercambio (1-a-1, bloque o
  evict) solo considera asignaciones de la misma pantalla y escritorio que la
  ventana enfocada (`screenName`, `desktopId`). Asignaciones de otro ámbito se
  ignoran por completo: no ocupan el destino, no se intercambian, no se
  desalojan y sus reservas minimizadas no se desplazan.
- **Destino con reserva minimizada:** no hay intercambio con una ventana
  minimizada; se aplica R8 (la reserva se libera si el snap la ocupa).
- **Destino subdividido — swap de bloque (1 ↔ N) (resuelto, pregunta 2):** si
  `B` tiene varios ocupantes visibles, se aplica el intercambio por bloque
  cuando `W` parte de una ranura canónica `A` sin redimensionar (`resized ==
  false`) y los ocupantes `X1…Xn` cumplen:
  - son elegibles (R1), están en la misma pantalla/escritorio y no
    redimensionados (`resized == false`);
  - sus ranuras canónicas forman una **partición limpia** de `B`: disjuntas dos
    a dos y su unión cubre exactamente `B` (sin huecos ni solapes parciales);
    las reservas minimizadas se ignoran y eliminan según R8;
  - al aplicar a cada `Xi` su posición relativa dentro de `B` sobre la ranura
    `A` (fracciones normalizadas de su ranura respecto a `B`, proyectadas sobre
    `A`), el resultado coincide con una de las 20 ranuras canónicas y respeta
    el `minFrame` de `Xi`; `W` cabe en `B`.

  Resultado: `W → B` (ranura canónica `B`, `resized: false`) y cada `Xi →` la
  ranura canónica resultante del mapeo dentro de `A`. Todas conservan
  `restoreRect`; las geometrías se reafirman con R13. El swap de bloque tiene
  prioridad sobre la transición normal y sobre evict, y es el comportamiento
  por defecto sin modificador extra.
- **Ejemplo canónico (bloque):** `W` en `LEFT`, `RIGHT` ocupado por `TR` + `BR`.
  `Super+→`: `W → RIGHT`, `TR → TL` y `BR → BL`. Después, con `W` en `RIGHT`,
  `Super+←` deshace el intercambio: `W → LEFT`, `TL → TR`, `BL → BR`.
- **Fallback de destino subdividido:** si no se cumple alguna condición del
  swap de bloque (ocupantes redimensionados, huecos, solapes parciales, mapeo
  que no cae en ranura canónica, `minFrame`, distinta pantalla/escritorio o
  ventana no elegible), se aplica R4: rechazo si `B` no cumple el mínimo de `W`
  o evict si procede.
- **Vía barra de acción (`snapTo`):** aplica la misma prioridad de swap por
  defecto de R4 y el swap de bloque 1 ↔ N cuando `W` tiene ranura canónica
  origen `S0` sin redimensionar; si no hay `S0` desde el que intercambiar
  (ventana flotante), se resuelve con evict.

### 6.5 Redimensionado con ventanas adyacentes

El redimensionado usa el mismo flujo direccional, pero **sí exige un
modificador extra**: `Super+Shift+←/→/↑/↓`. Sin `Shift`, la flecha ejecuta la
transición normal o el swap por defecto (sección 6.4). Con `Shift`, no se
cambia de estado/ranura: se mueve el borde del foco y se ajustan las ventanas
adyacentes.

- **Semántica de la dirección:** la flecha indica hacia dónde crece el foco.
  `Super+Shift+→` expande el foco por su borde derecho; `←` por el izquierdo;
  `↑` por el superior; `↓` por el inferior.
- **Afectación en cadena local:** el foco gana `resizeStep` (o el máximo
  posible) en esa dirección y las ventanas adyacentes que tocan ese borde
  ceden la misma distancia en sentido contrario. Si el borde del foco toca
  varias ventanas (p. ej. `LEFT` contra `TR` y `BR` apiladas), todas las que
  tocan el segmento se reducen en la misma cuantía; el borde permanece recto.
- **Sin vecino:** si hay espacio libre en esa dirección, el foco crece hacia
  él sin afectar a otras ventanas; si ya está contra el borde del área útil, es
  no-op.
- **Límites:** la expansión se recorta al máximo posible que:
  - no saca ninguna ventana del área útil,
  - no introduce solapes (R3),
  - respeta el tamaño mínimo de todas las ventanas afectadas (`minFrame`),
  - conserva los huecos `snapGap`.
  Si el máximo calculado es 0, la operación es no-op.
- **Aviso de límite:** cuando el paso solicitado se recorta (`aplicado > 0` pero
  menor que `resizeStep`) o el máximo es 0, se muestra una señalización
  transitoria: el borde limitante se resalta en rojo (trazo de ~2–3 px sobre el
  borde del foco y de la ventana vecina implicada si el tope es su `minFrame`) y
  aparece un mensaje breve junto a él («Límite de pantalla», «Tamaño mínimo» o
  «Separación mínima»). Se oculta a los ~600 ms, se reinicia con cada pulsación
  recortada y desaparece al cambiar de ventana/escritorio/pantalla o al iniciar
  otro gesto. Es un overlay interno no enfocable y click-through,
  independiente del overlay selector: no cambia el estado del FSM de UI (sigue
  en `IDLE`), no entra en el registro de ventanas ni acepta eventos. Si el paso
  completo cabe sin recorte, no se muestra aviso.
- **Reversibilidad:** para devolver espacio se enfoca la ventana vecina y se
  expande en dirección contraria (no hay un comando separado de «encoger»).
- **Intercambio posterior:** el swap de la sección 6.4 intercambia las
  `effectiveRect` de las ventanas (cada una conserva su `restoreRect`).
- **Persistencia del tamaño:** una ventana redimensionada sigue siendo
  `ZONED`, conserva su ranura canónica de origen como contexto y pasa a tener
  `rect`/`effectiveRect` propio (`resized: true`). Un nuevo snap canónico o un
  `unsnap` reemplazan/descartan el tamaño personalizado; un swap intercambia
  los `rect` efectivos entre las dos ventanas (sección 6.4).

### 6.6 Redimensionado con ratón en tiling (`Super` + clic y arrastrar)

Plasma/KWin permite redimensionar con `Super` + clic y arrastrando el ratón
(en este entorno, sin `MouseBindings` personalizados en `kwinrc`, el valor por
defecto de KWin es `Super+clic derecho` + arrastrar; `Super+clic izquierdo`
queda para mover). El script no fija el botón: reacciona a cualquier gesto con
`mode = resize`, por lo que cubre ambos botones si el usuario los configura.
Ese gesto debe seguir funcionando cuando la ventana está acoplada y debe
ajustar también a las ventanas adyacentes, igual que R16.

- **Inicio:** `interactiveMoveResizeStarted` distingue si el gesto es
  movimiento o redimensionado (`mode = resize`). Solo en modo resize y con la
  ventana en estado `ZONED` se activa el redimensionado en tiling. En ventanas
  `FLOATING` se conserva el comportamiento nativo de KWin.
- **Punto de agarre:** KWin puede iniciar el resize desde cualquier punto de la
  ventana, no se restringe a bordes/esquinas; el borde o esquina que KWin esté
  redimensionando define las direcciones afectadas (izquierda/derecha/
  arriba/abajo; una esquina afecta dos ejes a la vez). El script deduce esas
  direcciones con `mouseResizeEdges(rect, pos)` replicando la gravedad de
  `MouseResize` de KWin sobre el `frameGeometry` inicial (tercios horizontales
  en las bandas superior/inferior y mitades en la banda central; tercios
  verticales para arriba/abajo) y las convierte en deltas con
  `mouseResizeDeltas(edges, dx, dy)`. Las direcciones quedan fijas durante el
  gesto.
- **Snapshots y arrastre:** al iniciar se guarda una copia de los `rect`
  efectivos de las asignaciones del mismo monitor/escritorio. En cada
  actualización del arrastre (señal `interactiveMoveResizeStepped` y sondeo del
  cursor cada 16 ms, por si KWin deja de emitir pasos al topar con su propio
  límite) se calcula el delta respecto al snapshot, se recorta a los límites
  (área útil, `minFrame`, `snapGap`, sin solapes) y se aplica en tiempo real al
  foco y a las ventanas adyacentes que tocan el borde arrastrado, con la misma
  regla de la sección 6.5. Las asignaciones vivas reflejan el preview para que
  el aviso de límite y el resto de la UI vean la geometría actual.
- **Vecinos múltiples:** si el borde tocado coincide con varias ventanas (por
  ejemplo `LEFT` contra `TR` y `BR`), todas reciben el mismo delta y el
  recorte se hace al mínimo común para que el borde siga recto.
- **Aviso de límite:** reutiliza la señalización de la sección 6.5 (resaltado
  rojo del borde/vecino limitante y mensaje breve) mientras el arrastre esté
  recortado por un límite; se oculta al soltar, cancelar o si el delta vuelve a
  cero.
- **Actualización:** las escrituras de geometría se hacen de forma inmediata o
  limitada por frame, no con el retardo de R13; al terminar
  (`interactiveMoveResizeFinished`) se aplica una última reafirmación (R13).
- **Commit:** al soltar se persisten los nuevos `rect` con `resized: true` en
  todas las ventanas afectadas. Si no hubo desplazamiento o el máximo recortado
  es 0, no hay cambios. Cancelar con `Esc` restaura el snapshot inicial: al
  recibir `interactiveMoveResizeFinished` se compara la geometría actual del
  foco con la inicial y con la última planificada; si KWin restauró la inicial
  tras haberse movido, se restauran todas las ventanas del snapshot y sus
  asignaciones. Si el gesto se interrumpe por cierre de ventana, cambio de
  pantalla/escritorio o desactivación de `mouseResizeEnabled`, también se
  restaura el snapshot.
- **Interacción con el FSM de UI:** un gesto de redimensionado **no** es un
  arrastre a banda superior y no entra en `DRAG_*`; si había picker/assist
  abierto se cierra a `IDLE`. Al soltar no se dispara Snap Assist.
- **Geometría externa (R10):** durante un resize de tiling activo, los cambios
  de geometría del foco y de los vecinos son internos y no deben liberar
  asignaciones ni disparar R10. Si KWin aplica un tile/maximize nativo ajeno al
  gesto, se resuelve al finalizar según R10.
- **Configuración:** `mouseResizeEnabled` (por defecto `true`) permite desactivar
  la integración del ratón sin tocar el comportamiento nativo de KWin.

### 6.7 Transiciones suaves de geometría

Los cambios de geometría no interactivos se animan interpolando
`frameGeometry` en el propio script para que las ventanas no salten entre
zonas.

- **Alcance:** se animan el snap desde picker, banda superior y Snap Assist, las
  transiciones `Super+flecha` (incluidos swaps 1-a-1 y swaps de bloque), la
  restauración de ventanas desplazadas por `evict`, `unsnap`, la restauración
  de reservas minimizadas/suspendidas y el redimensionado con teclado
  (`Super+Shift+flecha`). Se animan todas las ventanas afectadas por la
  operación (foco, desplazadas, intercambiadas y evacuadas).
- **Sin animación:** el arrastre a banda superior y el resize con ratón siguen
  el cursor en tiempo real; tampoco se animan el commit/cancelación de una
  sesión de resize con ratón, los no-op y las operaciones que no cambian la
  geometría. La animación solo se aplica a ventanas visibles (no minimizadas ni
  fullscreen) y nunca mientras hay una sesión de resize con ratón activa.
- **Parámetros (configurables):** duración base `150 ms` multiplicada por el
  factor global de animación de KDE (`kwinrc [KDE] AnimationDurationFactor`,
  equivalente a `animationTimeFactor` de KWin), con máximo `600 ms`; easing
  `Easing.OutCubic` e interpolación por frame a ~16 ms. La clave propia
  `animationsEnabled` (por defecto `true`) activa o desactiva tanto la
  animación de ventanas como el deslizamiento del selector. El factor se lee
  con `QtCore.Settings` (`location` de `kwinrc`, `category: "KDE"`) porque
  `KWin.readConfig` solo lee el grupo `Script-<id>`; se cachea y se relee al
  recargar la configuración, nunca en cada tick. Valores inválidos o negativos
  del factor se sanean a `1.0`. Si `animationsEnabled` es `false` o el factor
  es `0`, la duración efectiva es `0`: la geometría final se escribe de
  inmediato sin ticks ni animación (conservando R13 y el objetivo exacto) y el
  selector (`Behavior on y`) no se desliza.
- **Cálculo:** `easeOutCubic(t)` y `animationRect(from, to, progress)` (lógica
  pura en `logic.js`) interpolan `x`, `y`, `width` y `height` con redondeo
  entero en los frames intermedios. `animationFactor` y `animationDuration`
  sanean el factor KDE, aplican la clave de activación y el tope de 600 ms.
  Al alcanzar `progress >= 1` se escribe el rectángulo objetivo exacto de
  `planSnap`/`planResize`, nunca un valor interpolado.
- **Reafirmación R13:** mientras una ventana está animándose no se ejecutan
  pasadas de reafirmación sobre geometrías intermedias. Al terminar la
  animación se escribe el objetivo exacto y comienzan las pasadas restantes de
  R13 (cada 100 ms). La ventana en animación cuenta como escritura pendiente a
  efectos de R10 y del podado de asignaciones (`pruneAssignments`), y el
  temporizador de asentamiento de `POST_SNAP` espera a que no queden
  animaciones ni pasadas pendientes antes de evaluar la decisión de §5.5.
- **Interrupciones:** una nueva escritura sobre la misma ventana cancela su
  animación y arranca desde la geometría actual (retarget). Iniciar un arrastre
  o resize del usuario, minimizar, maximizar/entrar en fullscreen o cerrar la
  ventana cancela la animación de esa ventana. Un cambio de pantalla o
  escritorio completa de inmediato las animaciones en curso en su objetivo
  final y descarta el estado temporal; la destrucción del componente limpia
  animaciones y escrituras pendientes. Cancelar/restaurar un resize con ratón
  escribe el snapshot de forma inmediata, sin animación.

### 6.8 Eficiencia de sondeo y escritura

- **Sondeo de hover (idle):** el temporizador de hover sigue a 50 ms para
  reaccionar al botón de maximizar, pero si el cursor no cambió de posición, no
  cambió el estado de UI/hover y no hubo invalidación por eventos de
  ventana/configuración/entorno/geometría, se omite el recorrido de
  `Workspace.stackingOrder` y el cálculo de `maximizeButtonRect`. El candidato
  se reevalúa al moverse el cursor o ante cambios de ventana/configuración,
  entorno o estado. Con el selector visible, el hit-test de tarjetas reutiliza
  una sola transformación global del contenedor en lugar de llamar a
  `mapToGlobal` por cada tarjeta en cada tick.
- **Redimensionado con ratón:** el temporizador de 16 ms y la señal
  `interactiveMoveResizeStepped` comparten `onResizeTick`; la sesión recuerda
  la última posición del cursor procesada y omite el tick si no cambió, de modo
  que dos disparos con el mismo cursor no repiten `planResize` ni las
  escrituras de geometría. El temporizador se conserva como respaldo de la
  señal.
- **Reafirmación R13 condicional:** en cada pasada pendiente se limpia
  `tile`/`maximizeMode` como antes, pero solo se escribe `frameGeometry` si la
  geometría actual difiere del objetivo (tolerancia 0,5 px). Se evitan
  escrituras redundantes cuando la ventana ya está en su sitio; la primera
  escritura de la operación y las animaciones conservan su flujo exacto.
- **Restauración de atajos nativos en lote:** `restore` aplica primero los
  respaldos de las seis acciones y luego verifica su aplicación en una única
  ventana de hasta 50 comprobaciones × 0,2 s (10 s totales), en lugar de hasta
  50 intentos por acción (hasta 60 s). Reintenta `setForeignShortcutKeys` solo
  para las acciones pendientes y conserva el respaldo/TSV de las que fallen.
- **Caché de tamaño mínimo (`minFrameSize`):** `main.qml` mantiene una caché
  por identidad de ventana con el `minFrame` calculado (incluido el resultado
  nulo) para no recalcular geometría y tamaño mínimo de todas las ventanas en
  cada tick de resize ni en planificaciones sucesivas. La entrada de una
  ventana se invalida al añadirla o retirarla, cuando cambian sus propiedades
  de tamaño/decoración o su estado (minimizar, maximizar/fullscreen), y la
  caché completa se vacía al iniciar, terminar o cancelar una sesión de
  resize, ante cambios de configuración o entorno y al destruir el componente.
  La sesión de resize reutiliza así los mínimos durante todos sus ticks sin
  alterar el contrato de `Logic`.

## 7. Reglas para ventanas en zonas (R1–R18)

Cada ventana zonificada guarda una asignación:

```text
{
  window,
  slot,                            // ranura canónica de origen (dozavos)
  rect,                            // effectiveRect actual (píxeles)
  resized: bool,                   // true tras redimensionar (6.5 / 6.6)
  screenName, desktopId, area,
  restoreRect,                     // geometría flotante previa al primer snap
  originLayout, originZone,        // metadatos / asistencia
  reservedMinimized: bool,
  lastSlot: slot | null            // ranura recordada tras maximizar/fullscreen
}
```

En ventanas sin redimensionar `rect` coincide con `zoneRect(slot)`. En ventanas
redimensionadas `rect` es la geometría efectiva y `slot` conserva la ranura
canónica de contexto.

Los overlays internos (`pid == -1`, sin `normalWindow`) nunca entran al
registro.

- **R1. Elegibilidad.** Solo ventanas `normalWindow`, vivas, redimensionables,
  no fullscreen y no minimizadas. Diálogos, popups, docks, OSD y overlays
  internos quedan fuera. Para tarjetas de Snap Assist se excluyen además
  `skipTaskbar`.
- **R2. Ranura canónica.** Todo snap inicial se normaliza a una ranura en
  dozavos. Una ventana tiene como máximo una asignación. El ámbito es
  `(pantalla, escritorio)`: ventanas de otro escritorio/pantalla no interfieren.
  Tras un redimensionado (R16) se conserva la ranura canónica de origen como
  contexto y se usa `rect` (`effectiveRect`) para la geometría efectiva.
- **R3. Exclusividad y no solapamiento.** Dos ventanas `ZONED` en la misma
  pantalla y escritorio no pueden tener rectángulos efectivos que se solapen
  en área (cualquier solape positivo). Las flotantes sí pueden solaparse con
  todo. Una minimizada conserva su ranura como reserva, invisible para la
  ocupación.
- **R4. Resolver un snap (`resolveSnap(W, S, contexto)`).** Antes de aplicar
  nada se comprueba que `S` cumple el tamaño mínimo de `W`; si no, se rechaza
  y todo queda como estaba. Si el proveedor de `minFrame` no está disponible,
  devuelve `null` o dimensiones inválidas, se usa el mínimo por defecto
  `175 × 133 px` (mínimo de marco completo) y se registra aviso en la UI; el
  motivo de rechazo sigue siendo el genérico `minFrame`. La resolución de `planSnap`/`planTransition`
  acepta un ámbito opcional `(screenName, desktopId)` y, si se omite, lo
  deriva de la asignación de la ventana enfocada; las asignaciones de otra
  pantalla/escritorio no se consideran ocupantes, no se intercambian ni se
  desalojan.

  | Caso | Condición | Resultado |
  |---|---|---|
  | Libre | Ninguna asignación solapa `S` | `W → S`; se libera su ranura anterior si la tenía |
  | Misma ranura | `W` ya está en `S` | No-op de geometría; se actualiza contexto |
  | Swap | `W` tiene ranura origen `S0`, hay exactamente una `X` no minimizada que ocupa `S`, y `S0` cumple el mínimo de `X`; o hay varios `X` visibles que forman una partición limpia de `S` y procede el swap de bloque 1 ↔ N (sección 6.4) | 1-a-1: `W → S` y `X → S0`; bloque: `W → S` y cada `Xi` a su ranura mapeada en `S0`. Cada una conserva su `restoreRect`. Es el comportamiento por defecto, sin modificador extra |
  | Evict | Cualquier otro caso con solapes: `W` flotante sin `S0`, varias `X` que no forman partición limpia o no cumplen el swap de bloque, solape parcial, `X` no cabe en `S0`, `X` minimizada | `W → S`; toda `X` asignada que solape `S` pierde la asignación; las no minimizadas vuelven a su `restoreRect` (recortado al área útil), las minimizadas siguen minimizadas con su geometría; se libera `S0` |
  | Flotante no registrada | Una flotante cubre ≥ 85 % de `S` | No se toca; `W` queda encima si la acción es de usuario |
  | No cabe | `S` < tamaño mínimo de `W` | Rechazo, sin cambios |

- **R5. Captura de `restoreRect`.** Al entrar en una zona desde `FLOATING` se
  guarda `frameGeometry`. Si viene de `MAXIMIZED`/`FULLSCREEN`, se guarda la
  geometría restaurada que da KWin (o, si no se puede obtener, una ventana
  centrada al 70 % del área útil). Los saltos entre zonas y los swaps **no**
  pisan `restoreRect`. `restoreRect` es independiente del tamaño flotante
  recordado por aplicación (§6.3): se conserva aunque la ventana se cierre en
  la ranura, y ni las geometrías de `MAXIMIZED`/`FULLSCREEN` ni el fallback
  centrado al 70 % se guardan como tamaño recordado.
- **R6. Desacoplar (`unsnap(W)`).** `Win+Down`, drop fuera de zona o pérdida de
  snap restauran `restoreRect` recortado al área útil de la pantalla actual y
  cumpliendo tamaño mínimo; se elimina la asignación y la ventana pasa a
  `FLOATING`. El desacople no captura la geometría de la ranura como tamaño
  recordado: este solo se actualiza con geometría flotante normal válida
  (§6.3).
- **R7. Maximizar / fullscreen.** Al maximizar o entrar en fullscreen se libera
  la ranura (deja de contar como ocupada) pero se guarda `lastSlot` con su
  contexto. Al salir: si `lastSlot` sigue libre (ninguna asignación actual la
  solapa), la ventana sigue en la misma pantalla/escritorio y cabe, se
  reengancha a esa ranura y se reaplica la geometría; si no, `FLOATING`.
  Cuando otra ventana ocupa una ranura que era `lastSlot` de alguien, ese
  `lastSlot` se invalida. Maximizar o entrar en fullscreen no captura ni
  actualiza el tamaño flotante recordado; si la ventana vuelve a `FLOATING`
  (por `lastSlot` ocupado o restauración nativa), se reevalúa el tamaño
  recordado aplicable (§6.3).
- **R8. Minimizar.** La asignación se conserva como reserva
  (`reservedMinimized`): no ocupa hueco para Snap Assist ni candidatos, no
  bloquea el uso de la ranura por otras ventanas y puede ser desplazada. Si otra
  ventana hace snap en su ranura (o en una zona que la solape), la reserva se
  elimina (la minimizada sigue minimizada y no recibe geometría). Al restaurar
  (solo por métodos tradicionales nativos de KWin, sin atajos propios del
  script): si la reserva sigue, se reaplica la geometría de la ranura; si fue
  robada, la ventana restaura a `FLOATING`.
- **R9. Cierre.** `windowRemoved` elimina la asignación al instante y libera la
  ranura. **No hay reflujo automático** de las demás ventanas ni se abre Snap
  Assist por cerrar una ventana. Si había overlays abiertos, el FSM de UI
  decide refrescar o cerrar. Cerrar no borra el tamaño flotante recordado de la
  aplicación (se conserva el último tamaño flotante válido); al volver a abrir
  la ventana se le reaplica (§6.3, issue #25).
- **R10. Cambios externos de geometría.** Se ignoran variaciones producidas
  por escrituras propias pendientes, por `setMaximize`/`tile` provocados por
  nosotros o por un resize de tiling activo (sección 6.6, foco y vecinos). Si
  `frameGeometryChanged` difiere más de 1 px del objetivo sin escritura
  pendiente ni resize activo, o KWin tilea/maximiza nativamente una ventana
  zoned, se libera la asignación y la ventana pasa a `FLOATING`. Durante un
  arrastre o resize de tiling no se libera hasta soltar.
- **R11. Pantallas, escritorios y resolución.** Cambiar de escritorio actual no
  altera las asignaciones de cada escritorio. Mover una ventana a otra
  pantalla/escritorio libera su asignación; si se suelta en zona en la nueva
  pantalla, se crea una nueva. Si cambia la geometría de una pantalla
  (resolución, panel, escala), se recalcula cada ranura: si cabe y sigue sin
  solapes se reaplica; si no cabe, se desacopla a `FLOATING`.
- **R12. Ocupación y Snap Assist.**
  - El contexto es el layout de la acción de snap (`layoutId`, pantalla,
    escritorio, área, gap).
  - Una zona está ocupada si alguna ventana **no minimizada** de esa
    pantalla/escritorio cubre ≥ 85 % de su rect (`zoneOccupied` de
    `win11-snap-overlay`), usando el `rect` efectivo si está redimensionada.
    Las reservas minimizadas no cuentan.
  - Candidatas y tarjetas se rigen por la sección 5.4; máximo 6 tarjetas.
    El menú de huecos (`ASSIST`) se abre con zonas vacías aunque no haya
    candidatas (sección 5.5).
  - Al colocar una candidata se ejecuta `resolveSnap(candidata, primeraZona,
    {activate:false})`; si era zoned en otro sitio, eso libera o intercambia su
    ranura vieja según R4. Después se recalcula el siguiente hueco.
- **R13. Aplicación de geometría.** Toda asignación pasa por el servicio de
  escrituras pendientes (hasta 3 pasadas, ~100 ms): en cada pasada limpia
  `maximizeMode`/`tile` si hiciera falta y reescribe la ranura. Las
  operaciones no interactivas se animan según la sección 6.7: durante la
  animación no se reafirman geometrías intermedias; al escribir el objetivo
  exacto al final de la animación se ejecutan las pasadas restantes. Se cancela
  si la ventana se cierra, si empieza un arrastre/resize del usuario, si la
  ventana se minimiza o se maximiza/entra en fullscreen, o si se resuelve un
  nuevo snap/unsnap para esa ventana. El temporizador de asentamiento de Snap
  Assist (~300 ms, reintentado si queda trabajo pendiente) espera a que
  terminen las animaciones y las pasadas. Durante el resize con ratón las
  escrituras son inmediatas o limitadas por frame, con reafirmación final al
  soltar (sección 6.6).
- **R14. Límites conocidos.** No se reproduce la agrupación visual de la barra
  de tareas de Windows 11. Las asignaciones no se persisten entre recargas del
  script (las ventanas quedan donde estén pero sin registro). El tamaño
  flotante recordado por aplicación sí se persiste en
  `remembered-geometry.ini` y se reaplica al reabrir (§6.3). KWin no ofrece
  hook previo al cierre, por lo que el script no puede impedir que la propia
  aplicación escriba su tamaño en su estado; lo sustituye al reabrir. Los
  overlays propios no son ventanas de usuario.
- **R15. Intercambio por defecto en el flujo de transiciones.** Toda transición
  directa entre zonas cuya destino esté ocupado por una ventana visible se
  resuelve como intercambio 1-a-1 (`W ↔ X`) antes que como transición normal o
  evict, usando el mismo atajo `Super+flecha` sin modificador adicional. La
  regla completa y sus condiciones están en la sección 6.4 y extiende el caso
  Swap de R4 a todo el grafo de transiciones (todas las direcciones y pares
  posibles), incluido el swap de bloque 1 ↔ N cuando el destino está subdividido
  por una partición limpia. En ventanas redimensionadas el swap 1-a-1
  intercambia sus `rect` efectivos; el swap de bloque exige ventanas sin
  redimensionar y ranuras canónicas.
- **R16. Redimensionado con adyacentes.** `Super+Shift+flecha` es el único
  flujo de teclado que exige modificador extra. Desplaza el borde del foco en
  la dirección indicada y ajusta inversamente a las ventanas adyacentes que
  tocan ese borde (sección 6.5), en pasos de `resizeStep`, sin solapes, dentro
  del área útil, respetando `minFrame` (con el mínimo por defecto `175 × 133 px`
  si no está disponible o es inválido) y `snapGap`. El resultado se guarda como
  `rect` efectivo con `resized: true`; un nuevo snap canónico o un `unsnap`
  reemplazan o descartan ese tamaño personalizado, mientras que el swap
  intercambia los `rect` efectivos (R15). Si el paso se recorta o es no-op por
  límite, se muestra la señalización de límite de la sección 6.5.
- **R17. Redimensionado con ratón en tiling.** `Super` + clic y arrastrar
  (`mode = resize`; en el entorno de referencia el botón por defecto de KWin es
  el derecho, y se cubre igualmente el izquierdo si está configurado para
  redimensionar) sobre una ventana `ZONED` (con `mouseResizeEnabled`)
  redimensiona en tiempo real el foco y las ventanas adyacentes que tocan el
  borde o esquina arrastrados, desde cualquier punto de la ventana donde KWin
  inicie el gesto, con las mismas reglas de límites que R16 pero usando el
  delta del puntero desde el snapshot inicial. Al soltar persiste `rect` con
  `resized: true`; cancelar restaura el snapshot; no entra en `DRAG_*` ni abre
  Snap Assist. El detalle está en la sección 6.6. En ventanas `FLOATING` se
  mantiene el comportamiento nativo de KWin.
- **R18. Decisión tras acoplar.** Al dejar una ventana acoplada por primera
  vez a una zona (paso de `FLOATING`/`MAXIMIZED` a `ZONED`; nunca al
  maximizar, entrar en fullscreen o minimizar), tras el asentamiento: si es la
  única ventana de usuario abierta en el escritorio actual y mismo monitor, se
  abre KRunner y la UI vuelve a `IDLE`; si hay más ventanas abiertas se abre
  el menú de huecos (`ASSIST`) cuando haya zonas vacías y `snapAssist` esté
  activo. No dispara en transiciones entre zonas, swaps, resize ni
  restauración de minimizada. Detalle en la sección 5.5.

### 7.1 Flujo de `applySnap`

1. Validar que la ventana es snappable (R1) y que la zona cumple su tamaño
   mínimo (R4).
2. Calcular el rectángulo con el área del monitor de la ventana y `snapGap`.
3. Limpiar estado nativo de KWin: `setMaximize(false, false)`, `tile = null`.
4. Escribir `frameGeometry` (animado con transición suave si procede, sección
   6.7).
5. Reafirmar la geometría objetivo con escrituras pendientes tras la animación
   (R13).

## 8. Configuración

Leída de `kwinrc` (`KWin.readConfig`) con coerción segura y valores por
defecto:

| Clave | Default | Descripción |
|---|---|---|
| `snapGap` | `0` | Hueco interior entre zona y borde (px), como Win11; rango 0–32 |
| `hoverEnabled` | `true` | Hover sobre maximizar abre selector |
| `hoverDelay` | `600` | Tiempo de permanencia para abrir por hover (ms); rango 200–2000 |
| `dragTopEnabled` | `true` | Arrastrar a banda superior activa selector |
| `activationDistance` | `150` | Altura de la banda superior; rango 80–400 px |
| `snapAssist` | `true` | Mostrar menú de huecos (Snap Assist) tras acoplar |
| `assistZonePadding` | `6` | Margen interno visual (px) de las formas de huecos vacíos; rango 0–24 |
| `finderOnAlone` | `true` | Abrir buscador de Plasma (KRunner) al primer acople si la ventana es la única abierta del escritorio actual y mismo monitor (sección 5.5 / R18) |
| `pickerColumns` | `4` | Columnas del selector; rango 1–7 |
| `resizeStep` | `5` | Paso de redimensionado en % del área útil en la dimensión de la flecha (redondeado, mínimo 1 px); rango 1–50 |
| `mouseResizeEnabled` | `true` | Integrar `Super` + clic y arrastrar (`mode = resize`) en el tiling (sección 6.6 / R17) |
| `animationsEnabled` | `true` | Animar las transiciones de geometría y el deslizamiento del selector; si es `false`, escritura inmediata |
| `debugLog` | `false` | Log de depuración |

Los booleanos aceptan `true`/`"true"`/`1`; los números se sanean con
`clampNumber` dentro de rangos válidos. Estos defaults y rangos son los que
usan `contents/config/main.xml`, `contents/ui/config.ui` y `main.qml`.
Además, la duración efectiva de las animaciones se escala con `kwinrc [KDE]
AnimationDurationFactor` (leído con `QtCore.Settings` y cacheado hasta la
recarga de configuración), con base `150 ms` y tope `600 ms`; `0` desactiva
las animaciones igual que `animationsEnabled = false` (sección 6.7).
`Super+flecha` ejecuta transición/swap y `Super+Shift+flecha` ejecuta
redimensionado (R16); ambos flujos están implementados en `main.qml`.

## 9. Arquitectura prevista

### 9.1 `contents/code/logic.js` (implementado)

Lógica pura: catálogo de layouts, geometría, rejilla de tarjetas, banda
superior, zonas no aptas, ciclado de zonas, ocupación y coerción de config,
incluido `insetRect` para el padding visual de los huecos vacíos, y la memoria
de tamaño flotante por aplicación (`appIdentity`,
`validRememberedSize`, `isRememberableWindowState`, `rememberedSizeFor`,
`rememberWindowSize`, `serializeRememberedSizes`, `parseRememberedSizes`,
`rememberedWindowRect`).

### 9.2 `contents/code/logic.js` (implementado parcialmente)

**Implementado (corte UI, 2026-12-19):**

- Catálogo geométrico y 20 ranuras canónicas: `slotOf`, `slotAt`, `slotRect`,
  `slotsOverlap`, `slotContains`, `sameSlot`, `slotKey`, `slotArea`.
- Ocupación y decisión tras acoplar: `isReservedMinimized`, `zoneOccupied`,
  `emptyZones`, `occupiesAnyZone`, `postSnapDecision(snappedWindow, windows,
  emptyZones, settings, isFirstSnap)` (devuelve `'finder'`, `'gaps'` o
  `'none'`).
- Planificación de snap: `normalizeSlot`, `assignmentOf`, `minFrameOf`,
  `MIN_FRAME`, `normalizeMinFrame`, `fitsSlot`, `mapSlotInto`, `planGroupSwap` y
  `planSnap(assignments, window, targetSlot, minFrame, area, gap)`. `planSnap`
  devuelve `reject` / `noop` / `assign` / `swap` / `blockSwap` / `evict` con
  `moves`, `evicted` y `displacedReservations`. Una asignación `suspended`
  (ventana maximizada o en fullscreen) no se trata como `noop` cuando se
  acopla a su última ranura: es un `assign` y cuenta como primer acople.
  `minFrameOf`/`normalizeMinFrame` aplican el mínimo por defecto `175 × 133 px`
  cuando el mínimo falta, es `null`, lanza o tiene dimensiones no positivas/no
  finitas; `fitsSlot`, `planSnap` y `planResize` fallan cerrados con él.
- Coerción de configuración: `clampNumber`, `boolValue`.

**Implementado (segundo corte, 2026-12-19):**

- Transiciones directas (`§6.1`, `§6.4`, R15):
  - `slotState(slot)` devuelve el estado básico (`LEFT`, `RIGHT`, `TOP`,
    `BOTTOM`, `TL`, `TR`, `BL`, `BR`) de una ranura canónica, o `null` para las
    12 ranuras no básicas.
  - `planTransition(assignments, focusedWindow, direction, state, minFrame,
    area, gap)` aplica la tabla direccional de §6.1. `direction` es
    `'left'|'right'|'up'|'down'` y `state` es el estado de la ventana enfocada
    (`slotState(...)`, `'MAXIMIZED'`, `'FLOATING'`, `'CUSTOM'` o `null` para
    derivarlo de la asignación). Devuelve:
    - `{type: 'maximize'|'minimize'|'unsnap', window}` para las celdas de
      acción;
    - `{type: 'noop', reason}` (`floating`, `minimized`, `noTransition`,
      `direction`, `sameSlot`) o el resultado de `planSnap` (`reject`,
      `assign`, `swap`, `blockSwap`, `evict`) anotado con `from` y
      `targetSlot` cuando la celda apunta a una ranura.
  - `layoutZoneForSlot(slot)` devuelve `{layout, zone}` del primer layout que
    contiene la ranura (para reutilizar `applySnap`).
  - `assignmentRect(assignment, area, gap)` devuelve el `rect` efectivo de una
    asignación (`rect` si `resized`, si no `slotRect`).
- Redimensionado con adyacentes (`§6.5`, `§6.6`, R16/R17):
  - `planResize(assignments, focusedWindow, deltas, minFrame, area, gap)`
    puro. `deltas` es `{left?, right?, up?, down?}` en píxeles con signo
    (positivo = el foco crece por ese borde; negativo = encoge; un esquina
    combina dos ejes). Soporta teclado (`delta = resizeStep`) y ratón (delta
    variable desde el snapshot). Devuelve:
    - `type: 'resize' | 'noop'`;
    - `rects: [{window, rect}]` con el foco y las ventanas adyacentes
      modificadas (solo si `resize`);
    - `focusedRect`;
    - `requested` / `applied` por borde;
    - `limited: bool` y `reasons: [{edge, reason: 'screen'|'minFrame'|'gap',
      windows: []}]` con el borde limitante y las ventanas implicadas.
  - `mouseResizeEdges(rect, pos)` deduce los bordes/esquinas del gesto de
    ratón replicando la gravedad de `MouseResize` de KWin (tercios en las
    bandas superior/inferior, mitades en la banda central), y
    `mouseResizeDeltas(edges, dx, dy)` convierte el desplazamiento del cursor
    en `deltas` con signo para `planResize` (`left`/`up` invierten el signo del
    cursor; `right`/`down` lo conservan).
  - El redimensionado con ratón reutiliza `planResize` con un snapshot de los
    rects efectivos al iniciar el gesto (§6.6); `main.qml` aplica el preview en
    cada paso y persiste o restaura el snapshot al soltar.
- Transiciones suaves (`§6.7`, 2026-12-20):
  - `easeOutCubic(t)` aplica el easing de salida cúbico con `t` acotado a
    `[0, 1]`.
  - `animationRect(from, to, progress)` devuelve el rectángulo interpolado
    `{x, y, width, height}` con redondeo entero; en `progress >= 1` devuelve
    exactamente `to`.
- Memoria de tamaño flotante (`§6.3`, issue #25, 2026-12-25):
  - `appIdentity(info)` elige `desktopFileName`, con respaldo en
    `resourceClass`/`resourceName`, rechazando claves vacías, excesivas o con
    caracteres de control.
  - `validRememberedSize`, `isRememberableWindowState`, `rememberedSizeFor` y
    `rememberWindowSize` validan y actualizan de forma inmutable el mapa por
    aplicación; solo aceptan estado flotante normal (rechazan `deleted`,
    `minimized`, `maximizeMode`, `fullScreen`, `tiled`, `zoned`, `suspended`,
    `reservedMinimized`, `busy`, `normalWindow=false`, `pid=-1` y tamaños no
    positivos/no finitos).
  - `serializeRememberedSizes`/`parseRememberedSizes` redondean, ordenan y
    sanean el JSON persistido; `rememberedWindowRect(current, remembered,
    area, minFrame)` aplica solo ancho × alto, conserva la posición actual,
    recorta al área útil y respeta `minFrame`.

### 9.3 Componentes

**Implementado (2026-12-19):**

- `contents/ui/main.qml` (FSM de UI con `uiState`/`dispatch`, picker
  `Meta+Z`, hover sobre maximizar, arrastre a banda superior, aplicación de
  snap con `planSnap`, Snap Assist/menú de huecos, decisión KRunner, config y
  conexiones KWin; transiciones `Super+flecha` con `planTransition`,
  redimensionado `Super+Shift+flecha` con `planResize`, sesión de
  redimensionado con ratón y `LimitHint` como overlay `QuickWindow.Window`
  transparente al input integrado en el propio `main.qml`, no enfocable y
  ajeno al FSM de UI). El `PlasmaCore.Dialog` del selector usa
  `outputOnly: false` para recibir clics en Wayland.
- Memoria del tamaño flotante (issue #25): `main.qml` mantiene
  `rememberedSizes`/`rememberedQueue`, persiste la clave `sizes` en
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/remembered-geometry.ini`
  con `QtCore.Settings` (categoría `remembered-size`) y reaplica el tamaño
  recordado mediante la cola con temporizador de 50 ms y
  `writeSnapGeometry(..., 3, false)`; los hooks de ciclo de vida, snap,
  movimiento/resize interactivo, minimizado y suspensión alimentan la captura
  sin tocar `restoreRect` ni `rect`/`resized`.
- `contents/ui/LayoutCard.qml`, `contents/ui/AssistCard.qml`.
- `metadata.json`, `contents/config/main.xml`, `contents/ui/config.ui`.
- `contents/tools/native-arrows.sh` (con `takeover`, `restore`,
  `reset-script`, `reset-legacy`, `unload-script` y `auto-restore`; vive en el
  paquete para que la instalación desde la KDE Store sea autónoma, y
  `scripts/install.sh`/`uninstall.sh` lo usan desde ahí): libera o restaura
  las seis acciones nativas de KWin en conflicto con `Super+flecha` y
  `Super+Shift+flecha` usando `KGlobalAccel` por D-Bus (`gdbus`) y el respaldo
  en `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/native-arrow-shortcuts.ini`
  (con lectura de compatibilidad del antiguo `native-arrow-shortcuts.tsv`);
  los ayudantes fijan `umask 077`, crean y limpian sus temporales con `trap`
  de salida/señales y conservan permisos al reescribir estado con el fallback
  sin `kwriteconfig6`/`kreadconfig6`; `reset-script` da de baja todas las acciones `Dinamic Win11 Tiling:*` del
  componente `kwin` (manifiesto propio, claves de `kglobalshortcutsrc` y
  `allActionsForComponent`) para que se registren *fresh* con su secuencia
  declarada y no hereden `none` persistidos por `Autoloading`; `restore`
  aplica los respaldos en lote y verifica/reintenta las acciones pendientes en
  una sola ventana acotada de hasta 10 s, conserva el respaldo si el atajo no
  se pudo recuperar y elimina el marcador `bootstrap.ini`; `auto-restore`
  comprueba tras una pausa breve si faltan los archivos del script o
  `dinamic-win11-tilingEnabled` es `false`, descarga el script con
  `unloadScript`, llama a `reset-script`, restaura los nativos, deja
  `Enabled=false` si faltan los archivos y retira el vigilante y los
  marcadores de aprovisionamiento.
- `contents/tools/restore-watch.sh` (con `install` y `remove`): copia
  `native-arrows.sh` y `restore-watch.sh` a
  `${XDG_DATA_HOME:-$HOME/.local/share}/dinamic-win11-tiling/`, escribe
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/watcher.ini` e
  instala/retira las unidades de usuario
  `dinamic-win11-tiling-restore.path` + `.service` en
  `${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/`; la unidad `.path` vigila
  únicamente el directorio del paquete (`$DEST`) y `kwinrc` —no el directorio
  completo `kwin/scripts`— para no reaccionar a otros scripts de KWin; el
  servicio ejecuta `native-arrows.sh auto-restore`. Se comprobó que
  `PathChanged` sobre el directorio del paquete dispara tanto ante cambios
  internos como al borrar el directorio. `Environment=` y `ExecStart=` se
  escriben con comillas y escapes C de systemd (`\` → `\\`, `"` → `\"`), `%`
  duplicado (`%%`) para especificadores y `$` duplicado (`$$`) en `ExecStart`;
  `PathChanged=` es literal tras la expansión de especificadores (no procesa
  comillas ni barras invertidas: se comprobó que se conservan como parte de la
  ruta), así que se escribe sin comillas y con `%` duplicado. Rutas con
  espacios, comillas, `$`, `%`, `;`, `,` o `=` producen unidades válidas; si
  una ruta contiene caracteres de control, se avisa, se marca `watcher.ini`
  como `unsupported` y no se escriben unidades. Antes de crear la carpeta o
  copiar los ayudantes comprueba que `$HELPER_DIR`, `$HELPER` y
  `$HELPER_WATCH` no sean enlaces simbólicos, que sean del tipo esperado y
  que pertenezcan al usuario efectivo; si no, avisa, marca `watcher.ini`
  como `unsupported` y no escribe unidades ni copias. La carpeta de ayudantes
  y las copias quedan en modo `0700`; la unidad `.service` incluye
  `NoNewPrivileges=yes`, `UMask=0077` y `PrivateTmp=yes`. Retira además la
  unidad efímera `dinamic-win11-tiling-bootstrap.service`. Si
  `systemctl --user` falla se avisa sin abortar la instalación y se marca
  `watcher.ini` como `unsupported`.
- Aprovisionamiento empaquetado en `contents/ui/main.qml`:
  - `Component.onCompleted` lee `bootstrap.ini`. Si falta, toma el control de
    los seis atajos nativos con `DBusCall` (`shortcutKeys` y
    `setForeignShortcut`), guarda el respaldo con `QtCore.Settings` en
    `native-arrow-shortcuts.ini` (mismas claves con guion bajo que el helper),
    escribe `bootstrap.ini` (`done=true`, `mode=takeover`) y solo entonces
    activa `shortcutsReady`, que es la condición de instanciación de todos los
    `ShortcutHandler` (así se registran *fresh* sin chocar con los nativos).
  - Cada paso D-Bus se reintenta hasta dos veces (temporizador de 200 ms) y el
    tiempo máximo total es de 15 s. Si algún atajo nativo no se pudo consultar
    o liberar, `completeBootstrap` **no** activa `shortcutsReady` ni escribe
    `done=true`: los atajos del script quedan desactivados, se registra un
    aviso en el diario y la toma de control se reintenta completo en la carga
    siguiente.
  - Para instalar el vigilante sin depender del repo, escribe con
    `QtCore.Settings` la unidad de usuario efímera
    `dinamic-win11-tiling-bootstrap.service` y llama por D-Bus a
    `org.freedesktop.systemd1.Manager.Reload` y `StartUnit`; la unidad ejecuta
    `contents/tools/restore-watch.sh install`, que instala el vigilante y
    elimina la unidad efímera. La ruta del ayudante viaja en `Environment=`
    (`DINAMIC_WIN11_TILING_TOOL=...`, con `%` duplicado) y `ExecStart` usa la
    referencia `${DINAMIC_WIN11_TILING_TOOL}`, porque QSettings escapa comillas
    y barras invertidas de forma incompatible con el entrecomillado de
    `ExecStart`; los caracteres de control se rechazan. El aprovisionamiento
    inicial se considera completo solo cuando `watcher.ini` confirma
    `installed=true`: en cada carga se comprueba ese estado y, si el vigilante
    no está confirmado (fallo de systemd, `unsupported`, `false` o ausencia de
    `watcher.ini`), se reintenta la instalación; tras `StartUnit` un
    temporizador de 3 s avisa si aún no hay confirmación.
- `scripts/install.sh` (solo desarrollo; delega en `contents/tools`): retira
  primero el vigilante, copia `contents/` y `metadata.json` a
  `${XDG_DATA_HOME:-$HOME/.local/share}/kwin/scripts/dinamic-win11-tiling/`,
  descarga el script con `unloadScript`, ejecuta `reset-script`, toma o
  conserva los atajos nativos, escribe `bootstrap.ini`
  (`mode=takeover|keep`), habilita con `kwriteconfig6`, instala el vigilante y
  recarga con `org.kde.kwin.Scripting.start`. `--keep-native-arrows` omite la
  toma de control y `--replace-old` deshabilita `win11-snap-overlay` sin borrar
  archivos (`reset-legacy`). `scripts/uninstall.sh` retira el vigilante,
  deshabilita, descarga, ejecuta `reset-script`, elimina los archivos y restaura
  los atajos nativos. Ninguno de los dos usa ya `qdbus6`/`dbus-send` ni
  `reconfigure`.
- `contents/ui/main.qml` registra cada conexión de señal de ventana en
  `signalBindings` (`connectSignal`), las desconecta al retirar una ventana
  (`disconnectWindow`) y en `Component.onDestruction`, y conserva los guards
  `if (!root) return` como defensa adicional; así una recarga/descarga no deja
  callbacks de señales de ventanas apuntando a un `root` destruido.
- `README.md`, `LICENSE`.

**Pendiente para cortes posteriores:**

- Transiciones de pantalla completa, reacción inmediata a cambios externos de
  geometría (R10) y reajuste automático por cambio de geometría de pantalla
  (R11). La barra de acción (§6.2) queda cubierta por el selector, el hover,
  el arrastre y Snap Assist.

### 9.4 Referencias de implementación

- `win11-snap-overlay/contents/code/logic.js`: catálogo y geometría de zonas.
- `win11-snap-overlay/contents/ui/main.qml`: patrones KWin.
- `win11-snap-overlay/contents/ui/LayoutCard.qml`,
  `AssistCard.qml`: tarjetas y `KWinQml.WindowThumbnail`.
- `center-new-windows`, `movewindow`: `clientArea(MaximizeArea)` y redondeo de
  `frameGeometry`.
- `videowall`: uso de `window.tile` y `${area}`.

## 10. Pruebas y criterios de aceptación

- Estado actual: 51 tests en `tests/logic.test.mjs`, 12 de contrato de UI en
  `tests/ui.test.mjs`, 11 de instalación/empaquetado en
  `tests/install.test.mjs` y 2 del empaquetador de tienda en
  `tests/package.test.mjs`; 76 en total, todos pasan con `mise run test`.
- Cubierto: teselado exacto de los 7 layouts, alineación al píxel en tamaños
  impares y orígenes de monitor negativos/mixtos con huecos, huecos,
  `zoneRect`/`zoneRectIn`, tarjetas, banda, zonas no aptas,
  ciclado de zonas, ocupación/Snap Assist, coerción de config, catálogo de
  ranuras canónicas y solapes, `planSnap` (libre, no-op, rechazo por mínimo,
  swap 1-a-1 con y sin rect redimensionado, evict, reservas minimizadas
  desplazadas, swap de bloque 1 ↔ N y fallback; filtrado por
  pantalla/escritorio en snap, swap de bloque y transiciones),
  `planSuspendedRestore` (reenganche de `lastSlot` desplazando reservas
  minimizadas del mismo ámbito y desacople si está ocupado o sin `lastSlot`),
  `postSnapDecision`
  (KRunner en ventana única, menú de huecos con/sin candidatas y primer
  acople), `slotState`/`layoutZoneForSlot`/`planTransition` (tabla direccional
  completa, swap por defecto `TR ↔ BR`, block swap y evict desde `MAXIMIZED`),
  `assignmentRect`/`planResize` (expansión libre, límites de pantalla, cadena
  de vecinos, `minFrame`, `snapGap`, encogido, esquinas de dos ejes, ámbitos) y
  `mouseResizeEdges`/`mouseResizeDeltas` (gravedad y signos del arrastre),
  `easeOutCubic` y `animationRect` (transiciones suaves con objetivo exacto en
  `progress >= 1`); `animationFactor`/`animationDuration` (factor KDE saneado,
  clave `animationsEnabled` y tope de 600 ms), `insetRect` (padding uniforme
  con recorte a 1 px en rectángulos diminutos y valores nulos/negativos sin
  efecto) y la memoria de tamaño flotante (`appIdentity` con respaldo y
  saneado, captura solo en flotante normal, rechazo de `ZONED`/`MAXIMIZED`/
  `FULLSCREEN`/minimizada/suspendida/animada, persistencia JSON saneada y
  `rememberedWindowRect` solo-tamaño con recorte al área útil y `minFrame`).
  Las pruebas de mínimo cubren el valor por defecto
  `175 × 133 px` y el rechazo/recorte cuando el proveedor falta, devuelve
  `null` o da dimensiones inválidas, tanto en `fitsSlot`/`planSnap` como en
  `planResize`. El contrato QML de `tests/ui.test.mjs` comprueba la
  animación de geometría, su cancelación/retarget, que el resize con ratón no
  se anime, el cableado del ámbito y la restauración suspendida en `main.qml`
  y el contrato del aprovisionamiento empaquetado (`DBusCall` a
  `KGlobalAccel`, respaldo INI, `shortcutsReady` en todos los
  `ShortcutHandler`, unidad efímera con `/bin/bash` y aviso por systemd no
  disponible), las optimizaciones de eficiencia (caché de hover, hit-test de
  tarjetas con una transformación, deduplicación de ticks de resize y
  reafirmación condicional, la caché de `minFrameSize` con su invalidación por
  ventana/estado/sesión/entorno, el aviso y uso del mínimo por defecto en
  `minFrameSize`/`refreshDimZones`/`clampRectToArea`, la clave
  `animationsEnabled`, la lectura cacheada de `kwinrc [KDE]` con
  `QtCore.Settings` y el `Behavior on y` del selector, que las formas de
  huecos vacíos usan `assistZonePadding` solo como inset visual sin desplazar
  las tarjetas ni alterar `emptyZones`/`planSnap`, y la memoria de tamaño
  flotante: INI `remembered-geometry.ini`, carga/guardado, captura antes de
  acoplar, cola de reaplicación al añadir/restaurar, olvido al cerrar solo de
  la cola pendiente y que animaciones, reafirmación R13, `writeResizeGeometry`
  y el resize persistente nunca capturan tamaño recordado) y la restauración de atajos en lote con
  ventana acotada. `tests/install.test.mjs` valida el flujo empaquetado con el
  paquete copiado a `~/.local/share/kwin/scripts/` y herramientas simuladas
  (`gdbus`, `kwriteconfig6`, `kreadconfig6`, `systemctl`): ayudantes
  autocontenidos en `contents/tools/`, ausencia de `qdbus6`/`dbus-send`,
  toma de atajos con respaldo INI, instalación del vigilante con rutas propias
  del paquete, degradación con aviso si systemd de usuario no está disponible,
  restauración por `auto-restore` al eliminar o desactivar el complemento
  desde Ajustes (limpieza de atajos, acciones del script, marcadores y
  archivos), la vigilancia acotada a `$DEST`/`kwinrc`, la restauración en
  lote de atajos con fallo acotado que conserva el respaldo, la limpieza de
  temporales y la conservación de permisos al reescribir estado con el
  fallback de awk, y la lectura de respaldos TSV heredados; los tests nuevos
  cubren el escapado de unidades con rutas que contienen espacios, comillas,
  `%`, `$`, `;`, `,` y `=`, el rechazo sin escribir unidades ante caracteres
  de control y el rechazo de directorios/archivos de ayudantes que sean
  enlaces simbólicos o ajenos, además del endurecimiento de la unidad del
  servicio y del arranque efímero. El contrato de UI
  añade el reintento por paso, el timeout de 15 s, que `shortcutsReady` solo se
  active con el aprovisionamiento completo y el reintento del vigilante hasta
  `installed=true`. `tests/package.test.mjs` ejecuta
  `scripts/package.mjs` y verifica que el `.kwinscript` contenga exactamente
  `metadata.json` y `contents/`, sin archivos de desarrollo, con los permisos
  de ejecución conservados y el SHA-256 publicado.
- Validado en sesión virtual KWin 6.3.6 (Wayland, pantalla virtual
  1280×720): carga del script, picker `Meta+Z` con selección de layout/zona y
  `Return`/`Escape`, apertura/cierre de picker por hover, arrastre a banda
  superior con asomo/despliegue y snap, Snap Assist con zonas vacías y
  tarjetas, colocación por tarjeta/dígito, cierre por `Escape` y al abrirse
  otra ventana, geometría final exacta y apertura de KRunner mediante
  `DBusCall`. No hay suite automatizada de UI en el repositorio.
- Pendiente de validación en vivo por el usuario (tras `mise run install` en
  su sesión KWin): atajos `Super+flecha`/`Super+Shift+flecha` con las seis
  acciones nativas liberadas por el instalador, resize con ratón y aviso
  visual de límite. Pendiente también de validar en vivo la fluidez de las
  transiciones suaves de la sección 6.7 (snap, transiciones, swaps, resize con
  teclado) y que el arrastre/resize con ratón no se animan; así como la
  reapertura de ventanas cerradas en un hueco, maximizadas o en fullscreen
  para comprobar que recuperan su último tamaño flotante (issue #25).
  Pendientes para
  cortes posteriores: transiciones de pantalla completa, detección inmediata
  de cambios externos de geometría (R10) y reajuste automático por cambio de
  geometría de pantalla (R11); la barra de acción global queda cubierta por el
  selector, hover, arrastre y Snap Assist.
- La resolución del conflicto de atajos nativos se valida con un servicio
  D-Bus simulado de `KGlobalAccel` en una sesión aislada (`native-arrows.sh
  takeover`/`restore`/`reset-script`/`auto-restore`, incluyendo respaldo,
  conflictos, reintentos y baja de acciones `Dinamic Win11 Tiling:*` con
  `none` persistido) y con el flujo de `install.sh`/`uninstall.sh` y de
  `restore-watch.sh` (`systemctl` simulado) sin tocar la sesión KWin real.
- Corrección del registro de atajos y del ciclo de vida pendiente de
  validación en vivo tras el siguiente `mise run install`: comprobar que
  `Super+flecha`, `Super+Shift+flecha`, picker/Assist y `Meta+Z` quedan con
  atajo aunque `kglobalshortcutsrc` tuviera `none`, y que eliminar/desactivar
  el complemento o ejecutar `mise run uninstall` restaura los seis atajos
  nativos.
- Criterio de aceptación UI: el overlay abre/cierra según el FSM de la
  sección 5; el snap aplica geometría exacta y reafirma; los intercambios de
  ventanas (1-a-1 y por bloque 1 ↔ N) ocurren por defecto con la misma tecla de
  transición y sin modificador extra; `Super+Shift+flecha` y `Super` + clic y arrastrar
  (`mode = resize`) redimensionan foco y adyacentes sin solapes y respetando
  mínimos; un gesto de resize sobre `ZONED` no abre picker/Snap Assist ni
  dispara snap por banda superior; cuando `Super+Shift+flecha` o el arrastre con
  ratón se recorta por un límite, se resalta el borde implicado en rojo y se
  muestra el mensaje breve sin bloquear la interacción; Snap Assist ocupa zonas vacías; al acoplar por
  primera vez a una zona (`FLOATING`/`MAXIMIZED` → `ZONED`), si la ventana es
  la única abierta en el escritorio actual y mismo monitor se abre KRunner y
  si hay más ventanas se abre el menú de huecos (con tarjetas si hay
  candidatas, solo huecos si no); no hay solapes entre ventanas zoned; cerrar una ventana no
  refluye ni abre Assist.

## 11. Decisiones sustituidas y registro de cambios

- **20 ranuras:** se mantiene el catálogo canónico de 20 dozavos como destino
  de `snapTo` desde la barra de acción.
- **Escalera de `Win+←/→`:** la tabla anterior de 20 filas
  (`Lhalf → Lthird → Lwide → Lquarter → Lhalf`, espejos, promociones, etc.)
  queda **sustituida** por las transiciones directas de la sección 6.1 para
  las 8 zonas básicas. Las 12 ranuras restantes solo se alcanzan por la barra
  de acción (sección 6.2).
- **Caja `ZONAS`:** eliminada del diagrama de la sección 6. Las zonas son
  estados de primer nivel.
- **Añadidos al FSM de ventana:** `FULLSCREEN` y retorno al estado previo;
  `MAXIMIZED → FLOATING` y `MINIMIZED → FLOATING` por restaurar; reserva de
  ranura al minimizar desde zona/maximizado.
- **Intercambio por defecto (swap):** antes el swap solo estaba contemplado en
  R4 para `snapTo` con una ventana origen `S0`; ahora toda transición directa
  con destino ocupado intercambia ventanas por defecto sin modificador, tiene
  prioridad sobre la transición normal (p. ej. `TR ↔ BR` con `Super+↓/↑` en
  lugar de ir a `RIGHT`) y aplica a todos los pares/direcciones equivalentes
  (secciones 6.4 y R15).
- **Redimensionado con adyacentes:** añadido `Super+Shift+flecha` como flujo
  que sí exige modificador extra. Mueve el borde del foco y encoge/expande
  vecinos adyacentes de forma local, con `rect` efectivo y `resized: true`
  (sección 6.5 y R16); antes no existía modelo de redimensionado.
- **Redimensionado con ratón en tiling:** añadido soporte de `Super` + clic y
  arrastrar (`mode = resize`) de Plasma/KWin sobre ventanas `ZONED`
  (sección 6.6, R17), afectando foco y vecinos en tiempo real, sin entrar en
  `DRAG_*`; en `FLOATING` se mantiene el comportamiento nativo. La
  confirmación de la pregunta 4 sustituye el botón fijo «clic izquierdo» por
  la detección por `mode = resize`: en el entorno de referencia el valor por
  defecto de KWin es `Super+clic derecho` + arrastrar (sin `MouseBindings`
  personalizados), y `Super+clic izquierdo` se cubre si el usuario lo configura
  para redimensionar; el gesto puede iniciarse desde cualquier punto de la
  ventana.
- **Decisión tras acoplar y menú de huecos:** antes `POST_SNAP` solo abría
  Snap Assist con `hay zonas vacías && candidatas`; ahora se evalúa la sección
  5.5: ventana única → buscador de Plasma (KRunner), varias ventanas → menú de
  huecos (`ASSIST`) con o sin candidatas si hay zonas vacías. Añadida `R18` y
  la clave `finderOnAlone`; el resto de flujos (maximizado, fullscreen,
  minimizado, swap, restauración y resize) no dispara la decisión.
- **Confirmación de la decisión tras acoplar:** se cierra la validación
  pendiente: «buscador de Plasma» es KRunner, «menú de gaps» es el menú de
  huecos (`ASSIST`), el conteo abarca solo el escritorio actual y el mismo
  monitor, y la decisión se dispara únicamente en el primer acople
  (`FLOATING`/`MAXIMIZED` → `ZONED`).
- **Confirmaciones del 2026-12-19 (preguntas 4, 5 y 6):** el gesto de resize
  con ratón se detecta por `mode = resize`, cubre cualquier botón configurado
  con `Super` (por defecto clic derecho en este entorno; clic izquierdo también
  si se configura) y puede iniciarse desde cualquier punto de la ventana
  (sustituye la redacción anterior centrada en «clic izquierdo» y
  bordes/esquinas); se confirma `scripts/install.sh --replace-old` para
  deshabilitar `win11-snap-overlay` sin borrar archivos; y se valida este SRS,
  desbloqueando la implementación de `contents/ui/main.qml`.

- **Confirmaciones del 2026-12-19 (pregunta 1, reserva minimizada):** se
  aclara que la reserva minimizada no inutiliza la ranura: no cuenta para
  ocupación/Snap Assist y se elimina en cuanto otra ventana hace snap sobre
  ella o sobre una zona que la solape, de modo que la minimizada restaura
  después como `FLOATING`. Se mantiene la reserva de R8.
- **Confirmaciones del 2026-12-19 (pregunta 1, retorno a FLOATING):**
  `MAXIMIZED → FLOATING` se dispara con `Super+↓` y con los métodos
  tradicionales nativos de KWin; `MINIMIZED → FLOATING` y la salida de
  `FULLSCREEN` se realizan solo por métodos tradicionales nativos de KWin. El
  script no añade atajos propios para restaurar minimizadas ni para salir de
  fullscreen.

- **Pregunta 2 resuelta — swap de bloque (1 ↔ N):** sustituye el fallback R4
  cuando el destino está subdividido por varios ocupantes visibles que forman
  una partición limpia y el mapeo relativo a ranuras canónicas respeta
  `minFrame`: `W → B` y cada `Xi →` su sub-ranura en `A`, conservando
  `restoreRect`; es reversible (ej. `LEFT` ↔ `RIGHT` con `TR`+`BR` →
  `TL`+`BL`) y tiene prioridad sobre evict. Si no se cumplen las condiciones,
  se mantiene el fallback R4.
- **Pregunta 3 resuelta — convención de resize y aviso de límite:** se mantiene
  la convención (la flecha indica crecimiento, paso `resizeStep` configurable,
  sin comando explícito de encoger; deshacer expandiendo al vecino). Se añade
  señalización transitoria de límite: resaltado rojo del borde limitante y
  mensaje breve («Límite de pantalla», «Tamaño mínimo», «Separación mínima»)
  en teclado y ratón, como overlay interno no enfocable que no altera el FSM.
- **Pregunta §12.1 resuelta (2026-12-19) — grafo de transiciones completo:**
  se añaden a §6.1 y al diagrama §6 las flechas que faltaban para hacer el
  grafo simétrico: `TR ↔ BR`, `TR ↔ TL`, `TL ↔ BL`, `TL ↔ TR`, `BL ↔ BR`,
  `BL ↔ TL`, `BR ↔ BL`, `BR ↔ TR`, y `TOP ↔ BOTTOM` (`↓`/`↑`), además de
  explicitar `FLOATING` por `Super+flecha` (`←→` mitades, `↑` maximizar, `↓`
  minimizar). La tabla de §6.1 pasa a ser direccional por estado. El swap
  `TR ↔ BR` de §6.4 deja de ser una excepción y aplica la regla general de
  destino ocupado. `MAXIMIZED ↓` y `BOTTOM ↓` restauran/desacoplan a
  `FLOATING`; en `MAXIMIZED` con asignación suspendida se retira la asignación
  y se restaura `restoreRect`.

- **Implementación de transiciones, resize y `LimitHint` (2026-12-19):**
  - `planTransition` delega el destino de ranura en `planSnap`, de modo que el
    swap 1-a-1, el swap de bloque y el fallback R4 son la regla general para
    todo destino ocupado; `MAXIMIZED ↓` y ranuras no básicas ↓ devuelven
    `unsnap` (en `MAXIMIZED` con asignación suspendida se retira y se restaura
    `restoreRect`).
  - `LimitHint` se integra como `QuickWindow.Window` transparente al input en
    `main.qml` (no se crea un `LimitHint.qml` separado): resaltado rojo de
    3 px sobre el borde recortado del foco y, si el tope es `minFrame` de una
    o varias vecinas, también sobre el borde opuesto de esas vecinas; etiqueta
    breve con el primer motivo («Límite de pantalla», «Tamaño mínimo» o
    «Separación mínima»), visible ~600 ms y reiniciable con cada paso
    recortado. No altera `uiState` ni entra en el registro de ventanas.
  - El resize con teclado usa `planResize` con un delta de `resizeStep` % del
    área útil en la dimensión de la flecha (mínimo 1 px) y persiste foco y
    vecinos con `resized: true` y escrituras `writeSnapGeometry`.
  - El resize con ratón deduce los bordes arrastrados replicando la gravedad
    `MouseResize` de KWin (`mouseResizeEdges`) y los deltas con signo
    (`mouseResizeDeltas`); mantiene un snapshot de los `rect` efectivos al
    iniciar el gesto, actualiza foco y vecinos en tiempo real con
    `interactiveMoveResizeStepped` y sondeo de 16 ms, refleja el preview en las
    asignaciones vivas, muestra `LimitHint` mientras haya recorte y al soltar
    persiste los `rect` finales con reafirmación R13. El `Esc` de KWin restaura
    la geometría inicial del foco antes de `interactiveMoveResizeFinished`; si
    se detecta esa restauración tras haber habido cambios, se restauran todas
    las ventanas y asignaciones del snapshot. Cierres de ventana, cambios de
    pantalla/escritorio o desactivar `mouseResizeEnabled` también restauran el
    snapshot.
- **Conflictos de atajos nativos de KWin (2026-12-19):** se sustituye la
  limitación anterior que dejaba el conflicto a la reasignación manual del
  usuario. `scripts/install.sh` toma por defecto `Super+flecha` y
  `Super+Shift+flecha`: libera con `KGlobalAccel.setForeignShortcutKeys` las
  seis acciones nativas `Window Quick Tile Left/Right/Top/Bottom` y
  `Window to Previous/Next Screen`, guarda sus atajos previos en
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/native-arrow-shortcuts.tsv`
  y `scripts/uninstall.sh` los restaura cuando el script ya está descargado.
  `--keep-native-arrows` conserva los atajos nativos. El script mantiene sus
  secuencias (§6.1/§6.5) y no altera el tileo nativo por ratón, botones ni los
  métodos nativos de minimizar/fullscreen. Motivo: KGlobalAccel descarta la
  secuencia duplicada y las acciones del script quedaban con `none`
  (transiciones y resize `←`/`→` no llegaban a registrarse). Además se
  corrige la descarga en caliente: los callbacks de señales de ventana
  (`connectWindow`) comprueban `if (!root) return` para no lanzar
  `TypeError ... of null` cuando el script se descarga con ventanas vivas, y
  el instalador fuerza descarga/recarga para que los atajos se registren tras
  liberar los nativos.
- **Atajos del script en `none` y eliminación fuera de `uninstall.sh`
  (corrección 2026-12-19):** sustituye la suposición anterior de que bastaba
  liberar los atajos nativos y recargar para que las acciones del script
  tomaran su secuencia. KGlobalAccel con `Autoloading` devuelve las claves
  persistidas de cualquier acción no *fresh* aunque `ShortcutHandler` declare
  otra secuencia; un `none` previo (de la primera versión con conflicto o de
  teclas transitorias) dejaba sin atajo `Move window ←/↑/→/↓`, `Resize window
  ←/→`, `Show snap layouts` y picker/Assist. Ahora:
  - `native-arrows.sh reset-script` localiza las acciones
    `Dinamic Win11 Tiling:*` (manifiesto, claves de `kglobalshortcutsrc` y
    `allActionsForComponent`) y las da de baja con
    `KGlobalAccel.unregister` antes de volver a cargar el script.
  - `install.sh` deshabilita, fuerza `unloadScript` por D-Bus y espera
    `isScriptLoaded=false`; luego limpia, copia, toma/restaura nativos,
    habilita, recarga e instala el vigilante. `uninstall.sh` hace la secuencia
    inversa y además descarga/limpia antes de restaurar los nativos.
  - Para cubrir la eliminación desde Ajustes de KDE/KPackage o el borrado
    directo (que no ejecutan `uninstall.sh` y dejan el script cargado en
    memoria y `Enabled=true`), `restore-watch.sh` instala una unidad de
    usuario systemd `.path` + `.service` (`dinamic-win11-tiling-restore`) que
    vigila `kwin/scripts` y `kwinrc` y ejecuta `auto-restore` tras una pausa
    breve: descarga forzada, `reset-script`, restauración de los nativos y
    `Enabled=false` si faltan los archivos.
  - `main.qml` registra las conexiones de señales de ventana en
    `signalBindings`, las desconecta en `windowRemoved` y en
    `Component.onDestruction`, y conserva los guards `if (!root) return`; esto
    sustituye la protección solo por guards y evita que callbacks de una
    instancia descargada sigan disparándose sobre un `root` nulo. Las
    conexiones ya filtradas por versiones antiguas sin desconexión pueden
    persistir hasta cerrar esas ventanas o reiniciar KWin/sesión.
- **Implementación del corte UI (2026-12-19):** el FSM de UI usa un único
  `uiState` y `dispatch(event, payload)`; KRunner se invoca con `DBusCall`
  (`org.kde.krunner` `/App` `org.kde.krunner.App` `display`); los defaults y
  rangos de configuración quedan fijados en §8.2 y en `main.xml`/`config.ui`.
  `applySnap` determina `first` ignorando asignaciones `suspended` (un snap
  desde `MAXIMIZED`/fullscreen a su última ranura vuelve a ser primer acople
  para §5.5/R18), y `reassertTick` limpia `tile`/`maximizeMode` en cada pasada
  de reafirmación (R13). La discordancia `TR ↔ BR` de §6.1 frente a §6.4 se
  anota como pendiente en §12 antes de implementar las transiciones.
- **Input del selector en Wayland (corrección 2026-12-19):** sustituye el
  uso de `outputOnly: true` en el `PlasmaCore.Dialog` del picker, heredado de
  la suposición de que solo afectaba a X11. En Plasma 6.3 (`libplasma`
  `Plasma/6.3`, `src/plasmaquick/dialog.cpp`), `type: OnScreenDisplay` con
  `outputOnly: true` marca la ventana con `Qt::WindowTransparentForInput`: el
  selector se veía, pero todos los clics lo atravesaban y el `MouseArea` de
  `LayoutCard` nunca recibía `onClicked`. El flujo de banda superior seguía
  funcionando porque sondea el cursor y aplica al soltar sin clics sobre el
  overlay. El diálogo principal pasa a `outputOnly: false`; los overlays
  auxiliares (`previewOverlay`, `limitHintOverlay`) conservan su
  transparencia al input.
- **Pointer del selector y atajos heredados (corrección 2026-12-19, issue
  #10):** sustituye la decisión anterior de mantener `previewOverlay` y
  `limitHintOverlay` como `QuickWindow.Window` con
  `Qt::WindowTransparentForInput`. En KWin 6, `InternalWindow::hitTest` no
  consulta ese flag: solo descarta la ventana si tiene máscara no vacía que no
  contiene el punto o si su `QWindow` tiene la propiedad `outputOnly`; las
  ventanas internas están siempre en `OverlayLayer`, así que el overlay del
  preview (visible al seleccionar zona) quedaba por encima del selector y se
  comía hover y clic (un `Qt::Popup` experimental tampoco lo resolvía: el
  overlay seguía por encima y absorbía la pulsación). Los dos overlays
  auxiliares pasan a ser `PlasmaCore.Dialog` con `type: OnScreenDisplay`,
  `location: Desktop`, `backgroundHints: NoBackground` y `outputOnly: true`
  (mismo mecanismo que el OSD propio de KWin); el selector mantiene
  `outputOnly: false` y sus flags sin `Qt::Popup`. Además,
  `install.sh --replace-old` ejecuta `native-arrows.sh reset-legacy`, que
  neutraliza (`setForeignShortcutKeys` vacío) y da de baja (`unregister`) las
  acciones «Windows 11 Snap Overlay: *» bajo el componente `kwin`: con
  `Autoloading` sus atajos persistidos (`Esc`, `Return`, flechas, dígitos,
  `Meta+Z`) seguían capturándose aunque el plugin antiguo estuviera
  deshabilitado, impidiendo cerrar el selector con `Esc` y usar las teclas
  del picker. Las pruebas de contrato de `tests/ui.test.mjs` y
  `tests/install.test.mjs` cubren ambos extremos.

- **Transiciones suaves de geometría (2026-12-20, issue #11):** sustituye la
  escritura instantánea de `frameGeometry` en snap, transiciones `Super+flecha`,
  swaps, `evict`, `unsnap`, restauraciones y resize con teclado por una
  animación JS de 150 ms con `Easing.OutCubic` interpolando `frameGeometry` a
  ~60 fps, con objetivo final exacto y reafirmación R13 posterior (sección
  6.7). No se añade clave de configuración (valores fijos coherentes con el
  overlay); el arrastre y el resize con ratón siguen siendo inmediatos. Se
  sustituye la redacción de R13 y el flujo de `applySnap` para incluir la
  animación y la espera de `POST_SNAP` a que termine. Añadidas `easeOutCubic`
  y `animationRect` en `logic.js`.
- **Desacoplo de `install.sh`/`uninstall.sh` e instalación desde la KDE Store
  (2026-12-20, issue #12):** sustituye el modelo anterior en el que
  `scripts/install.sh` era el único que copiaba el paquete, liberaba los
  atajos nativos, habilitaba el complemento e instalaba `restore-watch.sh`, y
  `scripts/uninstall.sh` el único que restauraba. El paquete instalado por
  KPackage/KCM (KDE Store) debe sostenerse sin repo ni `mise`:
  - Los ayudantes de tiempo de ejecución pasan a `contents/tools/`
    (`native-arrows.sh`, `restore-watch.sh`) para viajar dentro del paquete;
    `scripts/install.sh` y `scripts/uninstall.sh` quedan como envoltorios de
    desarrollo que llaman a esas herramientas.
  - El respaldo de atajos nativos pasa a
    `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/native-arrow-shortcuts.ini`
    (claves con guion bajo, secuencias `a:b:c:d` separadas por `;`), escribible
    tanto por `QtCore.Settings` desde QML como por `kwriteconfig6` desde los
    helpers; `restore` sigue leyendo el TSV antiguo como compatibilidad.
  - `main.qml` hace el aprovisionamiento inicial al cargar si no existe
    `bootstrap.ini`: toma el control de las seis acciones nativas con
    `DBusCall` (`shortcutKeys`/`setForeignShortcut`), guarda el respaldo con
    `QtCore.Settings`, escribe `bootstrap.ini` y difiere la creación de todos
    los `ShortcutHandler` hasta `shortcutsReady` para que se registren *fresh*
    una vez liberados los nativos. Después instala el vigilante de systemd
    escribiendo la unidad efímera
    `dinamic-win11-tiling-bootstrap.service` con `QtCore.Settings` y
    llamando a `org.freedesktop.systemd1.Manager.Reload` + `StartUnit`; la
    unidad ejecuta `contents/tools/restore-watch.sh install`, que copia los
    helpers a `~/.local/share/dinamic-win11-tiling/`, crea las unidades
    `.path`/`.service`, marca `watcher.ini` y se elimina.
  - `auto-restore` retira el vigilante, los helpers copiados y los marcadores
    (`bootstrap.ini`, `watcher.ini`) además de restaurar los atajos, de modo
    que reactivar el complemento repite el aprovisionamiento desde QML.
  - Se elimina la dependencia de `qdbus6`/`dbus-send` y de
    `org.kde.KWin.reconfigure`: la descarga/recarga usa `gdbus` sobre
    `org.kde.kwin.Scripting` (`unloadScript`/`isScriptLoaded`/`start`).
    `systemctl --user` sigue siendo necesario para el vigilante y la
    instalación del mismo desde el paquete; si falta se avisa y la limpieza
    automática queda degradada.
  - Se añaden pruebas del flujo empaquetado (instalación tipo tienda con
    paquete copiado y aprovisionamiento, y desinstalación tipo KCM con
    `auto-restore`) con `gdbus`, `kwriteconfig6`, `kreadconfig6` y
    `systemctl` simulados.
- **Primer corte de la auditoría (2026-12-21, issue #17):** la planificación de
  `planSnap`/`planGroupSwap`/`planTransition` filtra por ámbito
  `(screenName, desktopId)` para no desalojar ni intercambiar ventanas de otra
  pantalla/escritorio (R2/R4/§6.4). Al salir de fullscreen/maximizado,
  `lastSlot` sigue considerándose libre frente a reservas minimizadas, pero
  estas se desplazan y eliminan al reenganchar la ventana (R3/R7/R8/§6.3).
  Restaurar una ventana minimizada que sigue maximizada/fullscreen no escribe
  geometría de ranura. Se añade `planSuspendedRestore` en `logic.js` para
  cubrir ambos flujos con pruebas puras.
- **Segundo corte de la auditoría: eficiencia y portabilidad (2026-12-21,
  prioridades 1 y 3):** se añade el sondeo de hover con caché/invalidación por
  eventos y hit-test de tarjetas con una sola transformación global; se
  deduplica `onResizeTick` por última posición de cursor en la sesión de
  resize; la reafirmación R13 solo escribe cuando la geometría difiere del
  objetivo; y `native-arrows.sh restore` aplica respaldos en lote y verifica
  en una ventana única de hasta 10 s. El vigilante systemd deja de vigilar
  `$SCRIPTS_DIR` y se limita a `$DEST` y `kwinrc`. Se documenta la matriz de
  compatibilidad y la limitación de i18n en §2/README y se añaden validaciones
  puras para orígenes negativos, pantallas pequeñas y bandas estrechas. La
  duración configurable de animación, la caché de `minFrameSize` y el fixture
  rápido de pruebas de instalación quedan separados en la issue #19.
- **Corte de release 1.0.0 (2026-12-22):** se incrementa
  `KPlugin.Version` de `0.2.0` a `1.0.0`, se actualiza el estado de README/SRS
  y se añade `CHANGELOG.md` con el resumen del corte. Sin cambios funcionales.
- **Auditoría #17: temporales y permisos (2026-12-24):** `native-arrows.sh`
  fija `umask 077`, registra los temporales de `ini_delete`, `restore` y
  `reset-script` en un array y los elimina siempre con `trap` de salida y
  señales; el fallback sin `kwriteconfig6`/`kreadconfig6` conserva el modo del
  archivo original al reemplazarlo (`chmod --reference`/`stat`). El vigilante
  `restore-watch.sh` usa también `umask 077` y crea su carpeta de ayudantes y
  copias con modo `0700`.
- **Auditoría #19: caché de `minFrameSize` (2026-12-24):** `main.qml` añade
  una caché por identidad de ventana que reutiliza el mínimo durante los ticks
  de resize y las planificaciones, invalidando la entrada ante cambios de
  tamaño/geometría/estado de la ventana y vaciándola al añadir/retirar
  ventanas, en los límites de una sesión de resize, ante cambios de
  configuración/entorno y en `Component.onDestruction`. Se mantiene el
  contrato de `Logic` y la animación configurable queda pendiente. La issue
  #17 deja además documentada la deriva de README/SRS (barra de acción y
  estado de R10/R11) sin cambiar el comportamiento.
- **Nota de alcance (2026-12-24):** la mejora de velocidad de la suite de
  pruebas de instalación (fixture rápido) se deja fuera de este corte por
  indicación del usuario.
- **Empaquetado de tienda y primer release 1.0.0 (2026-12-21):** se define
  `scripts/package.mjs` (tarea `mise run package`) como fuente única del
  artefacto para la KDE Store: un `.kwinscript` (ZIP con `metadata.json` y
  `contents/` en la raíz, sin archivos de desarrollo) cuyo nombre y versión
  salen de `metadata.json` (`KPlugin.Version`). El empaquetador valida
  estructura KWin/Script, id, semver, archivos obligatorios y permiso de
  ejecución de los ayudantes, e imprime el SHA-256. El primer release público
  se fija como **1.0.0** y se publica con el flujo gitflow: rama
  `release/1.0.0` desde `develop`, tag `v1.0.0` en `main`, release de GitHub
  con el `.kwinscript` adjunto y subida manual del mismo archivo y capturas a
  la ficha de la KDE Store. Los puntos medios de la auditoría #17 (reintento
  del vigilante, aprovisionamiento parcial y escapado de systemd) quedan
  cubiertos por el tercer corte de la auditoría (PR #21).
- **Tercer corte de la auditoría: aprovisionamiento seguro (2026-12-21):**
  resuelve los tres puntos medios restantes del PR #16.
  - **Reintento del vigilante:** `main.qml` confirma la instalación leyendo
    `watcher.ini` (`installed=true`) en cada carga y reintenta la unidad
    efímera si no está confirmada (`ensureWatcherInstall`), sin que la marca
    histórica `watcher=triggered` bloquee el reintento; tras `StartUnit` un
    temporizador de 3 s avisa si aún no hay confirmación.
  - **Aprovisionamiento parcial:** cada consulta/liberación D-Bus se reintenta
    hasta dos veces con 200 ms de espera y el timeout global pasa de 5 s a
    15 s; si algún paso falla, `completeBootstrap` deja `shortcutsReady=false`
    (ningún `ShortcutHandler` se registra en conflicto con los atajos
    nativos), no escribe `done=true` y reintenta en la próxima carga.
  - **Escapado systemd:** `restore-watch.sh` escribe `Environment=` y
    `ExecStart=` con comillas y escapes C (`\` → `\\`, `"` → `\"`), `%`
    duplicado para especificadores y `$` duplicado en `ExecStart`; `PathChanged=`
    se escribe literal con `%` duplicado (systemd no procesa comillas ni
    escapes C en esa clave, verificado en vivo con `systemd-analyze` y unidades
    de usuario reales). Rechaza caracteres de control con aviso y
    `watcher.ini installed=unsupported` sin escribir unidades. En la unidad
    efímera que escribe `main.qml`, la ruta del ayudante viaja por
    `Environment=` (QSettings escapa `"` y `\`, y systemd los desescapa una
    vez) y `ExecStart` referencia `${DINAMIC_WIN11_TILING_TOOL}`; las rutas
    con espacios o `%` dejan de rechazarse. Se añaden helpers puros
    `systemdEnvAssignment` y `systemdExecVarRef` en `logic.js`.
- **Pendientes #17/#19: mínimo por defecto de `minFrame` (2026-12-24):** se
  sustituye el comportamiento fail-open de `fitsSlot` (y el `1 × 1` implícito
  de `planResize`) cuando no había un mínimo utilizable. `logic.js` define
  `MIN_FRAME = { width: 175, height: 133 }` y `normalizeMinFrame`; `minFrameOf`
  devuelve ese mínimo cuando `minFrame` es ausente, `null`, la función devuelve
  `null`/invalida o lanza. El mínimo por defecto se aplica en `fitsSlot`
  (snap, swaps, transiciones), `planSnap` y `planResize` (teclado y ratón),
  manteniendo el motivo genérico `minFrame`. `main.qml` (`minFrameSize`) usa el
  mismo mínimo, lo cachea y registra un aviso al recurrir a él; las zonas no
  aptas se siguen atenuando con ese mínimo y `clampRectToArea` recorta con él.
  Las pruebas que necesiten simular ventanas más pequeñas deben pasar un
  `minFrame` explícito.
- **Pendientes #17/#19: animación configurable (2026-12-24):** sustituye la
  duración fija de 150 ms y la ausencia de clave de configuración de #11. Se
  añade `animationsEnabled` (defecto `true`) en `main.xml`, `config.ui` y
  `main.qml`, y la duración efectiva pasa a ser `150 ms × kwinrc [KDE]
  AnimationDurationFactor`, saneada (valores inválidos/negativos → `1.0`),
  con tope de `600 ms`. El factor se lee con un `QtCore.Settings` sobre
  `kwinrc` y `category: "KDE"` (no con `KWin.readConfig`, que solo lee
  `Script-<id>`), se cachea en `kdeAnimationFactor` y se relee en
  `Component.onCompleted` y `onConfigChanged`, no en cada tick. Con la casilla
  desactivada o factor `0`, la duración es `0`: `writeSnapGeometry` escribe el
  objetivo final de inmediato sin ticks ni animación, conserva R13 y el
  rectángulo exacto; el `Behavior on y` del selector usa la misma duración y
  tampoco se desliza con `0`. La lógica pura queda en `animationFactor` y
  `animationDuration`.
- **Pendientes #17/#19: modelo de confianza del vigilante y endurecimiento
  (2026-12-24):** se mantiene la copia de los ayudantes en
  `~/.local/share/dinamic-win11-tiling` (carpeta y archivos `0700`) en lugar
  de ejecutarlos desde la ruta empaquetada, porque el vigilante debe seguir
  disponible tras eliminar o desinstalar el paquete. Se documenta el modelo de
  amenaza (sesión del propio usuario, sin escalada de privilegios; no defiende
  frente a un proceso que ya escriba en los XDG del usuario). Como
  endurecimiento adicional, `restore-watch.sh` rechaza un directorio o
  archivos de ayudantes que sean enlaces simbólicos o no pertenezcan al
  usuario efectivo antes de crear/copiar nada, y las unidades `.service` del
  vigilante y del arranque efímero de `main.qml` fijan `NoNewPrivileges=yes`,
  `UMask=0077` y `PrivateTmp=yes`.
- **Issue #24: padding visual en las formas de huecos vacíos (2026-12-25):**
  se añade la clave `assistZonePadding` (0–24 px, 6 por defecto) en
  `main.xml`, `config.ui` y `main.qml`, y el helper puro `insetRect` en
  `logic.js`. Solo la ventana y el `MouseArea` de cada forma de hueco vacío
  usan el rectángulo con inset; `emptyZones`, `zoneRect`, `planSnap`,
  `planResize`, `snapGap` y la posición de `assistCardsWindow` conservan la
  geometría exacta, de modo que el acople, la ocupación y el clic fuera de la
  forma no cambian.
- **Issue #25: no recordar el tamaño en hueco, maximizada o fullscreen
  (2026-12-25):** se mantiene `restoreRect` y su restauración en `unsnap`
  (R5/R6), y se añade una memoria propia de solo tamaño (ancho × alto) por
  aplicación en `remembered-geometry.ini` (§6.3). Solo se captura/actualiza en
  estado flotante normal y se reaplica al reabrir con tres pasadas R13,
  recortando al área útil y respetando `minFrame`. No se capturan geometrías
  de `ZONED`, animaciones/reafirmación, `MAXIMIZED`/`FULLSCREEN`, reservas
  minimizadas/suspendidas ni `writeResizeGeometry`; la persistencia de
  `rect`/`resized: true` de las ranuras no cambia. Se documenta la limitación
  de KWin/QML: no existe hook previo al cierre y la app puede escribir su
  propio tamaño en su estado (por ejemplo `*staterc` de KDE); el script no
  puede impedirlo, pero al reabrir sustituye ese tamaño por el último flotante
  válido. Se añaden helpers puros y pruebas en `tests/logic.test.mjs` y
  contratos QML en `tests/ui.test.mjs`.

## 12. Preguntas abiertas, resueltas y pendientes de confirmación

### Resueltas (2026-12-19)

1. **Resuelta:** `MAXIMIZED → FLOATING` por `Super+↓` y por los métodos
   tradicionales nativos de KWin; `MINIMIZED → FLOATING` y `FULLSCREEN →
   FLOATING` solo por métodos tradicionales nativos de KWin. La reserva
   minimizada no inutiliza la ranura: no cuenta como ocupación y es desplazable
   al instante por cualquier snap que la solape (R8).
2. **Resuelta — swap de bloque 1 ↔ N:** con el destino subdividido por varios
   ocupantes visibles que forman una partición limpia y cuyo mapeo relativo cae
   en ranuras canónicas respetando `minFrame`, `W` ocupa el destino y los
   ocupantes se reparten la ranura origen conservando su posición relativa
   (sección 6.4, R15); si no se cumplen las condiciones, fallback R4.
3. **Resuelta:** se mantiene la convención de redimensionado (flecha = crecer,
   pasos de `resizeStep`, sin comando explícito de encoger; reversibilidad
   expandiendo al vecino) y se añade señalización de límite con resaltado rojo
   y mensaje breve (sección 6.5).
4. **Resuelta (sí):** gesto de resize en Plasma/KWin confirmado; R17 se activa
   con cualquier `mode = resize` (`Super+clic derecho` por defecto en este
   entorno sin `MouseBindings` personalizados; `Super+clic izquierdo` si se
   configura para redimensionar) y desde cualquier punto de la ventana.
5. **Resuelta (sí):** se incluye `--replace-old` en `scripts/install.sh`
   (tarea `mise run install-replace`) para deshabilitar `win11-snap-overlay`
   sin borrar sus archivos.
6. **Resuelta (sí):** SRS validado antes de implementar `main.qml`.
7. **Resuelta:** remoto `origin` y `gh` autenticado configurados; pendiente
   publicar cada rama y abrir su Pull Request hacia `develop`.
8. **Resuelta (2026-12-19) — discrepancia `TR ↔ BR`:** se completa el grafo de
   transiciones directas (§6.1, diagrama §6 y §11) añadiendo las flechas que
   faltaban entre cuadrantes y mitades (`TR ↓ → BR`, `BR ↑ → TR`, `TR ← → TL`,
   `TL → → TR`, `TL ↓ → BL`, `BL ↑ → TL`, `BL → → BR`, `BR ← → BL`,
   `TOP ↓ → BOTTOM`, `BOTTOM ↑ → TOP`) y documentando `FLOATING` por
   `Super+flecha`. El ejemplo canónico `TR ↔ BR` de §6.4 es la regla general
   de destino ocupado, no una excepción de swap.
9. **Resuelta (2026-12-19) — conflicto con atajos nativos de KWin:** KGlobalAccel
   no permite dos acciones con la misma secuencia y las transiciones
   `Super+flecha` junto al resize `Super+Shift+←/→` quedaban sin registrar
   frente a `Window Quick Tile ...` y `Window to Previous/Next Screen`. Se
   resuelve en el instalador: toma de control por defecto con respaldo y
   restauración al desinstalar, y `--keep-native-arrows` como alternativa sin
   tocar los atajos nativos (§2, §9.3, §11).

10. **Resuelta (2026-12-19) — atajos del script en `none` y restauración al
    eliminar/desactivar el complemento:** KGlobalAccel con `Autoloading`
    conserva entradas `none` no *fresh*; se resuelve con `reset-script`
    (`unregister`) antes de cada carga y con descarga forzada
    (`unloadScript`) verificada por `isScriptLoaded`. La eliminación por
    KCM/KPackage o borrado directo y la desactivación en `kwinrc` se cubren
    con el vigilante systemd de usuario (`restore-watch.sh` →
    `auto-restore`), que restaura los atajos nativos y limpia el estado
    huérfano; `mise run uninstall` sigue siendo la vía explícita. Las
    conexiones de señales de ventana se desconectan al retirar ventanas y en
    `Component.onDestruction` (`signalBindings`).
11. **Resuelta (2026-12-19) — clic/hover en el selector y `Esc` (issue #10):**
    el overlay de preview interceptaba el puntero por ser una ventana interna
    KWin por encima del picker; pasa a `PlasmaCore.Dialog` con
    `outputOnly: true` (igual que el limit-hint). Los atajos huérfanos de
    «Windows 11 Snap Overlay», que bloqueaban `Esc` y las teclas del selector,
    se limpian con `install.sh --replace-old` (`reset-legacy`).
12. **Resuelta (2026-12-20) — instalación desde la KDE Store sin repo ni
    `mise` (issue #12):** el paquete incluye sus ayudantes en `contents/tools/`
    y se aprovisiona al cargarse por primera vez: `main.qml` toma el control de
    los atajos nativos con `DBusCall`, guarda el respaldo con
    `QtCore.Settings` y, para instalar el vigilante que limpia y restaura al
    desinstalar o desactivar desde Ajustes, arranca `contents/tools/restore-watch.sh
    install` mediante systemd de usuario. El aprovisionamiento inicial de
    `main.qml` no necesita herramientas externas; `gdbus` es necesario para la
    restauración/limpieza de los ayudantes, `systemctl --user` para el vigilante
    (degradación con avisos si falta) y `kwriteconfig6`/`kreadconfig6` para los
    envoltorios de desarrollo. Detalle en §2, §9.3 y §11.
13. **Resuelta (2026-12-25) — memoria del tamaño flotante por aplicación
    (issue #25):** KWin no ofrece hook previo al cierre y las aplicaciones
    pueden guardar su tamaño en su propio estado. Se decide que el script
    guarde solo ancho × alto por aplicación (sin posición ni pantalla) cuando
    la ventana está flotante normal y lo reaplique al reabrir, recortando al
    área útil y respetando `minFrame`; `restoreRect` y `rect`/`resized` no
    cambian. Detalle en §6.3, R5–R7/R9/R14 y §11.

### Pendientes

No hay preguntas abiertas que bloqueen la implementación.

- **Issue #19 (resto de prioridad 2 de la auditoría de rendimiento):**
  fixture rápido para las pruebas de instalación (excluido de este corte);
  la animación configurable ya está resuelta en este corte.
- **Issue #17 (resto):** resuelto en este corte (mínimo por defecto
  `175 × 133 px` fail-closed y modelo de confianza/endurecimiento del
  vigilante documentados).
- **Seguimiento de la prioridad 3:** i18n de la interfaz/KCM y avisos
  (actualmente solo en español, sin catálogos) y validación en vivo de
  multimonitor con DPI mixto/escalado fraccional.
