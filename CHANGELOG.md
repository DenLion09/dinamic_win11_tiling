# Changelog

Todos los cambios relevantes de Dinamic Win11 Tiling se documentan en este
archivo. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/)
y el versionado semántico.

## [1.0.0] - 2026-12-22

Primer release público, empaquetado para la KDE Store como `.kwinscript`.

### Añadido

- Acoplamiento de ventanas por zonas tipo Windows 11 con siete diseños y
  atajos de teclado.
- Selector visual de diseños y zonas con `Meta+Z`, apertura por hover sobre el
  botón de maximizar y arrastre de ventanas a la banda superior.
- Snap Assist, menú de huecos y apertura de KRunner al acoplar una ventana
  única.
- Transiciones con `Super` + flechas, intercambio automático 1-a-1 y de bloque
  1 ↔ N, y política de desalojo.
- Redimensionado con `Super+Shift` + flechas y con el gesto de resize del
  ratón, con aviso visual de límite.
- Transiciones suaves de geometría al acoplar, mover e intercambiar ventanas.
- Pantalla de configuración y atajos ajustables.
- Paquete autónomo para la KDE Store con aprovisionamiento inicial de atajos
  desde QML, vigilante de usuario de systemd para restaurar los atajos nativos
  al desactivar o eliminar el complemento y ayudantes incluidos en el paquete.
- Empaquetador `mise run package` para generar el `.kwinscript` con validación
  de estructura, versión, archivos obligatorios y permisos, e imprimir su
  SHA-256.
- Suite de 61 pruebas en Node sobre lógica pura, contrato de UI, flujo de
  instalación/restauración y empaquetado.

### Corregido

- Planificación de acoplamiento, intercambio y transiciones acotada al ámbito
  de pantalla y escritorio.
- Restauración de ventanas minimizadas y suspendidas sin solapes ni reservas
  huérfanas.
- Limpieza de atajos huérfanos y restauración segura de los atajos nativos de
  KWin, incluido el reintento del vigilante y el escapado de rutas en unidades
  systemd.

### Limitaciones conocidas

- Barra de acción global y transiciones de pantalla completa pendientes para
  una iteración posterior.
- Textos de interfaz, configuración y avisos solo en español (sin catálogos
  de traducción).
- Validación en vivo de multimonitor con DPI mixto o escalado fraccional
  pendiente.
