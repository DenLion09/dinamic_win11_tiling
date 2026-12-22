// One snap-layout card: a mini diagram of the layout's zones, Windows 11
// style. Hovering (or, in picker mode, clicking) a mini zone selects it.
// Drawing uses the zone fractions from logic.js — the same fractions the
// fullscreen preview and the snap itself use, so all three always agree.
import QtQuick
import org.kde.kirigami as Kirigami

Item {
    id: card

    // The layout this card diagrams: {id, zones: [{id, fx, fy, fw, fh}]}.
    property var layout: null
    // Zone id currently highlighted on this card ("" for none), and the
    // zones too small for the target window (dimmed, not clickable).
    property string highlightedZone: ""
    property var dimZones: []
    // Mouse handling is picker-mode only: during a window drag the pointer
    // belongs to the move operation and selection is cursor-polled instead.
    property bool interactive: false

    signal zoneHovered(string zoneId)
    signal zonePicked(string zoneId)
    signal zoneUnhovered()

    width: Kirigami.Units.gridUnit * 13
    height: Kirigami.Units.gridUnit * 7

    Rectangle {
        anchors.fill: parent
        radius: 8
        color: Kirigami.Theme.backgroundColor
        border.width: 1
        border.color: Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.25)
    }

    Repeater {
        model: card.layout ? card.layout.zones : []

        Item {
            // One mini zone of the diagram.
            property string zoneId: modelData.id
            property bool dimmed: card.dimZones.indexOf(zoneId) >= 0
            property bool lit: card.highlightedZone === zoneId

            x: card.width * modelData.fx + 3
            y: card.height * modelData.fy + 3
            width: Math.max(1, card.width * modelData.fw - 6)
            height: Math.max(1, card.height * modelData.fh - 6)

            Rectangle {
                anchors.fill: parent
                radius: 4
                // Lit zone: accent fill. Idle: muted surface. Dimmed
                // (too small for the window): faded further.
                color: parent.lit
                    ? Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor, Kirigami.Theme.highlightColor, 0.75)
                    : Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.18)
                border.width: parent.lit ? 2 : 1
                border.color: parent.lit
                    ? Kirigami.Theme.highlightColor
                    : Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.3)
                opacity: parent.dimmed ? 0.35 : 1.0
            }

            MouseArea {
                anchors.fill: parent
                enabled: card.interactive && !parent.dimmed
                hoverEnabled: true
                onEntered: card.zoneHovered(parent.zoneId)
                onExited: card.zoneUnhovered()
                onClicked: card.zonePicked(parent.zoneId)
            }
        }
    }
}
