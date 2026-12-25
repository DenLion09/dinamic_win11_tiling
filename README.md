# Dinamic Win11 Tiling

Acoplamiento de ventanas tipo Windows 11 para **KDE Plasma 6 / KWin 6 (Wayland)**.

Organiza tus ventanas en zonas con atajos de teclado, un selector visual de
diseños, arrastre a la parte superior de la pantalla y un asistente que te
ayuda a completar los huecos libres. Si conoces los *Snap Layouts* de
Windows 11, la idea es la misma, adaptada a Plasma.

> **Estado actual (v1.0.0):** interfaz completa para el tiling descrito. KWin
> incluye el selector de diseños, la apertura por hover y por arrastre a la
> banda superior, el acoplamiento con `planSnap`, Snap Assist/menú de huecos,
> la apertura de KRunner al acoplar una ventana única, las transiciones
> `Super` + flechas con intercambio automático, el redimensionado con
> `Super+Shift` + flechas o con el gesto de resize del ratón y el aviso visual
> de límite, transiciones suaves configurables al acoplar, mover e
> intercambiar ventanas (150 ms escalados por la velocidad de animación global
> de KDE, desactivables), la pantalla de configuración y el instalador. El selector, el
> hover, el arrastre y Snap Assist ya cubren las 20 ranuras canónicas de la
> barra de acción. Quedan para otra iteración las transiciones de pantalla
> completa y la detección inmediata de cambios externos de geometría (R10);
> los cambios de geometría se detectan al planificar la siguiente operación.

## Qué podrás hacer

- **Elegir un diseño y acoplar la ventana activa** a una de sus zonas.
- **Arrastrar ventanas a la parte superior** para mostrar el selector y soltar
  sobre una zona.
- **Mover ventanas entre zonas** con `Super` + flechas, intercambiándolas
  automáticamente si el destino ya está ocupado.
- **Redimensionar una ventana acoplada** con `Super+Shift` + flechas o con
  `Super` + el botón de resize de KWin y arrastrar (por defecto clic derecho),
  ajustando también a las ventanas vecinas.
- **Completar huecos con Snap Assist**: tras acoplar una ventana, se resaltan
  las zonas libres y se ofrecen otras ventanas abiertas para ocuparlas.
- **Conservar tu sitio al minimizar o maximizar**: la ventana recuerda la zona
  de la que venía y vuelve a ella si sigue libre.

## Requisitos

- **Sesión y paquete**: KDE Plasma 6 / KWin 6 sobre Wayland. La instalación
  desde la KDE Store no necesita el repositorio ni `mise`.
- **Dependencias de ejecución**: `gdbus` (GLib) para consultar, liberar y
  restaurar los atajos nativos y limpiar las acciones del script en
  `KGlobalAccel`; `systemctl --user` (systemd de usuario) para el vigilante que
  restaura los atajos nativos al eliminar o desactivar el complemento; `bash`
  para los ayudantes incluidos en `contents/tools/`. Se recomienda tener
  `kwriteconfig6`/`kreadconfig6` (`kde-cli-tools`, presente en Plasma) para los
  scripts de desarrollo y la escritura de `kwinrc` en el flujo de restauración.
- El entorno de referencia del proyecto es Plasma 6.3.6 sobre Wayland, con una
  pantalla y panel inferior.

### Compatibilidad

| Entorno | Estado |
|---|---|
| Plasma 6.3.6 / KWin 6.3.6 en Wayland | Referencia y soportado |
| Otras versiones de Plasma 6 / KWin 6 en Wayland | Esperado, pendiente de validación en vivo |
| Plasma 5 / KWin 5 o sesión X11 | No soportado |
| Sin `systemd --user` | Degradado: sin vigilante automático (se reintenta en cada carga); restauración manual con `contents/tools/native-arrows.sh restore` |
| Sin `gdbus` | Degradado: los ayudantes de atajos fallan; el aprovisionamiento inicial desde QML sigue |
| Sin `bash` 4+ | No soportado por los ayudantes |
| Multimonitor, orígenes negativos, resoluciones bajas/impares | Lógica cubierta por pruebas; escalado mixto/DPI fraccional pendiente de validar en vivo |
| Idiomas distintos del español | No soportado aún (sin i18n) |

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
atenuadas y no se pueden elegir. Si una ventana no expone su tamaño mínimo, se
usa un mínimo por defecto de marco completo de **175 × 133 px** (se registra un
aviso en el diario) para no aceptar zonas demasiado pequeñas.

## Uso y atajos

> Todos los atajos del script pueden ajustarse en la configuración de KWin.
> El instalador libera por defecto los atajos nativos de KWin que chocan con
> `Super+flecha` y `Super+Shift+←/→` (ver Instalación).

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

En una ventana flotante, `Super+←/→` la acopla a la mitad izquierda/derecha,
`Super+↑` la maximiza y `Super+↓` la minimiza. En `MAXIMIZED`, `Super+↓`
restaura la ventana; en `TOP`/`BOTTOM` y cuadrantes, `Super+↓`/`Super+↑`
desacoplan a flotante o maximizan según la dirección.

### Redimensionar ventanas acopladas

- **`Super+Shift` + flecha**: la flecha indica hacia dónde crece la ventana
  enfocada. Las ventanas vecinas que tocan ese borde se ajustan para dejarle
  espacio, sin solaparse ni salirse de la pantalla. Si el paso llega a un
  límite, el borde implicado se resalta en rojo con un mensaje breve.
- **`Super` + botón de resize de KWin y arrastrar** (en KWin por defecto es
  `Super+clic derecho`; cubre cualquier botón configurado para redimensionar):
  redimensiona la ventana acoplada y sus vecinas en tiempo real, como en KWin
  normal pero manteniendo el diseño. Soltar guarda el nuevo tamaño; `Esc`
  restaura el tamaño inicial. En ventanas flotantes se mantiene el
  comportamiento nativo. Al llegar a un límite se muestra el mismo resaltado
  rojo y mensaje. Puede desactivarse con `mouseResizeEnabled`.

### Maximizar, minimizar y pantalla completa

- Al **minimizar** una ventana acoplada, su zona queda reservada. Si otra
  ventana ocupa esa zona mientras está minimizada, al restaurarla volverá como
  ventana flotante.
- Al **maximizar** o entrar en **pantalla completa**, la ventana recuerda su
  zona y vuelve a ella al salir si sigue disponible.
- Al **cerrar** una ventana, su zona queda libre; las demás no se recolocan
  automáticamente.
- Si cierras una ventana estando **acoplada en un hueco**, **maximizada** o en
  **pantalla completa** y la vuelves a abrir, recupera su último tamaño
  flotante válido (solo ancho × alto; la posición la decide KWin y se ajusta
  al área útil). El script no puede impedir que algunas aplicaciones escriban
  su propio tamaño al cerrarse, pero lo sustituye al reabrir.

### Snap Assist y menú de huecos

Cuando acoplas una ventana por primera vez a una zona, tras un breve instante:

- Si es la **única ventana abierta** en ese escritorio y monitor, se abre el
  buscador de Plasma (KRunner) para lanzar la siguiente aplicación.
- Si hay **más ventanas abiertas**, se muestran las zonas vacías del diseño y,
  si hay candidatas, tarjetas con hasta seis ventanas para colocarlas en el
  siguiente hueco. Haz clic en una tarjeta o pulsa su número. Las formas de los
  huecos vacíos se dibujan con un margen interno (`assistZonePadding`, 6 px por
  defecto, 0–24) para separarlas de los bordes; es solo visual y no cambia
  dónde se acoplan las ventanas.
- El asistente se cierra con `Esc`, al hacer clic en una zona, al cambiar de
  ventana o de escritorio.

Solo se abren ventanas del escritorio actual y del mismo monitor. Los diálogos,
paneles, ventanas internas y ventanas no redimensionables quedan fuera.

## Personalización

La configuración se guarda en `kwinrc` y puede editarse desde la pantalla de
ajustes del script en KDE (`kcm_kwin4_genericscripted`). Valores y rangos:

| Opción | Por defecto | Rango | Qué hace |
|---|---|---|---|
| `snapGap` | `0` | 0–32 px | Hueco entre la ventana y el borde de su zona |
| `hoverEnabled` | `true` | booleano | Abrir el selector al pasar el cursor sobre maximizar |
| `hoverDelay` | `600` | 200–2000 ms | Pausa necesaria antes de abrir por hover |
| `dragTopEnabled` | `true` | booleano | Activar el selector al arrastrar a la banda superior |
| `activationDistance` | `150` | 80–400 px | Altura de la banda superior que activa el despliegue |
| `snapAssist` | `true` | booleano | Mostrar el menú de huecos tras acoplar |
| `assistZonePadding` | `6` | 0–24 px | Margen interno visual de las formas que señalan huecos vacíos |
| `finderOnAlone` | `true` | booleano | Abrir KRunner al acoplar si es la única ventana abierta |
| `pickerColumns` | `4` | 1–7 | Número de columnas del selector |
| `resizeStep` | `5` | 1–50 % | Paso de redimensionado con teclado |
| `mouseResizeEnabled` | `true` | booleano | Integrar el gesto de resize del ratón en el tiling |
| `animationsEnabled` | `true` | booleano | Animar las transiciones de geometría y el deslizamiento del selector |
| `debugLog` | `false` | booleano | Escribir registros `[dinamic-win11-tiling]` en el diario de KWin |

La duración de las animaciones es de 150 ms multiplicados por la velocidad de
animación global de KDE (`kwinrc [KDE] AnimationDurationFactor`; `1.0` es
normal y `0` desactiva las animaciones), con un máximo de 600 ms. Se lee con
`QtCore.Settings` y se recarga al cambiar la configuración. Si desactivas
`animationsEnabled` o el factor global es `0`, las ventanas se colocan de
inmediato en su geometría final y el selector no se desliza.

## Instalación

### Desde la KDE Store (sin repositorio ni mise)

Instala **Dinamic Win11 Tiling** desde la KDE Store (Ajustes del sistema →
Scripts de KWin → Obtener nuevos scripts, o Discover) y actívalo en Scripts de
KWin. El paquete es autónomo:

- En la primera carga, `contents/ui/main.qml` detecta que falta
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/bootstrap.ini`,
  consulta y libera por D-Bus los seis atajos nativos en conflicto, guarda sus
  valores en
  `${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/native-arrow-shortcuts.ini`
  y solo entonces registra los atajos propios del script (`Meta+Z`,
  `Super+flecha`, etc.).
- En esa misma primera carga pide a systemd de usuario que ejecute
  `contents/tools/restore-watch.sh install` mediante una unidad efímera. El
  ayudante copia los scripts de restauración a
  `${XDG_DATA_HOME:-$HOME/.local/share}/dinamic-win11-tiling/` y activa el
  vigilante `dinamic-win11-tiling-restore.path` + `.service`.
- Si eliminas el complemento o lo desactivas desde Ajustes de KDE, el vigilante
  descarga el script de KWin, da de baja sus acciones en `KGlobalAccel`,
  restaura los atajos nativos, deja `dinamic-win11-tilingEnabled=false` si
  faltan los archivos y limpia los marcadores y el propio vigilante. Si vuelves
  a activar el complemento, la siguiente carga vuelve a aprovisionarlo desde
  cero.
- Si `systemctl --user` no está disponible o falla la instalación del
  vigilante, se registra un aviso en el diario y se reintenta en la siguiente
  carga del script; mientras tanto, ejecuta `contents/tools/native-arrows.sh
  restore` antes de quitar el complemento.
- Si la toma de control de los atajos nativos no se completa (por ejemplo, un
  fallo de D-Bus), los atajos propios del script quedan desactivados para no
  chocar con los de KWin: se registra un aviso y se reintenta en la siguiente
  carga. El resto de la interfaz (selector por hover/arrastre, Snap Assist)
  sigue operativa.

Los scripts del repositorio son solo para desarrollo (`mise run install`,
`mise run uninstall`); no se necesitan en la instalación desde la Store.

### Desde el repositorio (desarrollo)

Con [mise](https://mise.jdx.dev/):

```bash
mise run install              # instala y habilita el script
mise run install-replace      # además deshabilita win11-snap-overlay sin borrar sus archivos
mise run install-keep-native  # conserva los atajos nativos de KWin
mise run uninstall            # deshabilita, restaura los atajos nativos y elimina archivos
```

Los scripts copian el paquete en
`${XDG_DATA_HOME:-$HOME/.local/share}/kwin/scripts/dinamic-win11-tiling`,
habilitan la clave `Plugins/dinamic-win11-tilingEnabled` en
`${XDG_CONFIG_HOME:-$HOME/.config}/kwinrc` y piden a KWin que recargue con
`org.kde.kwin.Scripting.start` (ya no se usa `org.kde.KWin.reconfigure`). Si
KWin no carga el script en caliente, reinicia la sesión o ejecuta
`systemctl --user restart plasma-kwin_wayland.service`.

Por defecto, `install.sh` también libera los seis atajos nativos de KWin que
ocupan las mismas teclas que el script: `Window Quick Tile
Left/Right/Top/Bottom` (`Meta+←/→/↑/↓`) y `Window to
Previous/Next Screen` (`Meta+Shift+←/→`). Guarda sus valores previos en
`${XDG_STATE_HOME:-$HOME/.local/state}/dinamic-win11-tiling/native-arrow-shortcuts.ini`
y `uninstall.sh` los restaura. Solo se tocan esas seis acciones; el tileo
nativo por arrastre a bordes y los botones de maximizar/restaurar siguen
igual. Las instalaciones anteriores con `native-arrow-shortcuts.tsv` siguen
siendo compatibles: sus valores se leen y restauran igual.

La instalación también limpia las acciones previas propias del script en
`KGlobalAccel` antes de recargarlo, para que `Super+flecha`,
`Super+Shift+flecha`, `Meta+Z` y las teclas del selector se registren con la
secuencia declarada aunque `kglobalshortcutsrc` tuviera entradas `none`.
Además instala un vigilante de usuario de systemd
(`dinamic-win11-tiling-restore.path` + `.service` en
`${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/`): si eliminas o desactivas
el complemento desde Ajustes de KDE o borras sus archivos sin usar
`mise run uninstall`, el vigilante descarga el script, limpia su estado y
restaura los atajos nativos. Al volver a activarlo desde Ajustes, `main.qml`
repite el aprovisionamiento (toma de atajos y vigilante) como en una
instalación nueva.

Para conservar los atajos nativos y reasignar los del script a mano:

```bash
mise run install-keep-native
# equivalente a: bash scripts/install.sh --keep-native-arrows
```

En ese modo las acciones `Meta+←/→/↑/↓` y `Meta+Shift+←/→` del script
quedan sin atajo hasta que las reasignes en la configuración de atajos de
KDE.

## Seguridad y modelo de confianza

El modelo de amenaza es la sesión KWin/Plasma del propio usuario: no hay
ejecución remota ni escalada de privilegios. Para que el vigilante siga
funcionando aunque se elimine el paquete, los ayudantes se copian a
`${XDG_DATA_HOME:-$HOME/.local/share}/dinamic-win11-tiling/` con la carpeta y
los archivos en modo `0700`, propiedad del usuario. Esto no pretende proteger
frente a otro proceso que ya pueda escribir en los directorios XDG de ese
mismo usuario, porque tal proceso ya controla su sesión.

Antes de crear la carpeta o copiar los ayudantes, `restore-watch.sh` comprueba
que el directorio y los archivos destino no sean enlaces simbólicos, que sean
del tipo esperado y que pertenezcan al usuario actual; si la comprobación
falla, avisa, deja `watcher.ini` como `unsupported` y no escribe unidades ni
copias (se reintentará en la siguiente carga). Las unidades de servicio del
vigilante y del arranque efímero fijan además `NoNewPrivileges=yes`,
`UMask=0077` y `PrivateTmp=yes`.

## Limitaciones conocidas

- No imita la agrupación visual de la barra de tareas de Windows 11.
- Las asignaciones de zonas no se conservan si se recarga el script: las
  ventanas se quedan donde están, pero dejan de estar registradas.
- Los atajos `Super` + flechas y `Super+Shift` + `←/→` coinciden con atajos
  nativos de KWin. Tanto la instalación desde la Store como `install.sh` los
  liberan por defecto y el vigilante/`uninstall.sh` los restaura; si usas
  `--keep-native-arrows`, reasígnalos en la configuración de atajos de KDE.
- Si desactivas y vuelves a activar el complemento desde Ajustes de KDE, el
  vigilante restaura los atajos nativos al desactivar y `main.qml` vuelve a
  tomarlos al reactivar. Si habías usado `--keep-native-arrows`, ejecuta de
  nuevo `mise run install-keep-native` tras reactivarlo. Si el gestor de
  usuario de systemd no está disponible (o falla la instalación del vigilante),
  no hay restauración automática hasta que una carga posterior lo consiga:
  ejecuta `contents/tools/native-arrows.sh restore` antes de eliminar el
  complemento o usa `mise run uninstall`.
- Las transiciones de pantalla completa y la reacción inmediata a cambios
  externos de geometría (R10) quedan para una iteración posterior; los cambios
  de geometría se detectan al planificar la siguiente operación.
- Los textos de la interfaz, la pantalla de configuración y los avisos están
  solo en español; todavía no hay catálogos de traducción (i18n).
- Si tienes instalado el script antiguo `win11-snap-overlay`, ambos usan
  `Meta+Z` y el atajo entrará en conflicto mientras los dos estén activos;
  usa `mise run install-replace` o deshabilita el antiguo.

## Para desarrolladores y colaboradores

La especificación funcional y de diseño está en [`SRS.md`](SRS.md). La lógica
pura de geometría y decisiones vive en `contents/code/logic.js` y se prueba en
Node con `mise run test` (requiere [mise](https://mise.jdx.dev/) y Node
26.14.0, configurado en `mise.toml`).

### Empaquetado para la KDE Store

```bash
mise run package
```

Genera `dist/dinamic-win11-tiling-<versión>.kwinscript` (un ZIP con
`metadata.json` y `contents/` en la raíz, que es lo que instala KPackage desde
la Store) e imprime su SHA-256. La versión sale de `metadata.json`
(`KPlugin.Version`) y el empaquetador falla si no es semver, si falta algún
archivo obligatorio del paquete o si los ayudantes de `contents/tools/` pierden
el permiso de ejecución. Quedan fuera `scripts/`, `tests/`, `SRS.md`,
`README.md`, `LICENSE` y `.gitignore`; la carpeta `dist/` está ignorada por
git.

El flujo de publicación es: rama `release/<versión>` desde `develop` con el
aumento de versión y el `CHANGELOG.md`; `git flow release finish` mergea a
`main`, etiqueta `v<versión>` y devuelve `develop`; el release de GitHub lleva
adjunto el `.kwinscript` y, por último, ese mismo archivo y las capturas se
suben a la ficha de la KDE Store.
