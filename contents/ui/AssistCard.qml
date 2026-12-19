// One Snap Assist card: a live thumbnail of a window over its icon, with
// its caption and its 1..6 digit. Clicking it fills the first empty zone.
// KWin.WindowThumbnail needs OpenGL compositing; without it only the icon
// and caption draw, which is still enough to pick the right window.
import QtQuick
import org.kde.kirigami as Kirigami
import org.kde.kwin as KWinQml

Item {
    id: card

    // The KWin window this card offers (never a destroyed one: the owner
    // rebuilds the cards on windowRemoved before this can rebind).
    property var window: null
    // Digit shortcut shown on the card (1-based, 0 hides it).
    property int digit: 0

    signal chosen()

    readonly property bool hovered: mouse.containsMouse

    width: Kirigami.Units.gridUnit * 14
    height: Kirigami.Units.gridUnit * 10

    Rectangle {
        anchors.fill: parent
        radius: 8
        color: card.hovered
            ? Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor, Kirigami.Theme.hoverColor, 0.3)
            : Kirigami.Theme.backgroundColor
        border.width: card.hovered ? 2 : 1
        border.color: card.hovered
            ? Kirigami.Theme.highlightColor
            : Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.25)
    }

    Item {
        id: picture
        x: 8
        y: 8
        width: parent.width - 16
        height: parent.height - 34

        Kirigami.Icon {
            anchors.centerIn: parent
            width: Math.min(56, picture.height * 0.55)
            height: width
            source: card.window ? card.window.icon : ""
        }

        KWinQml.WindowThumbnail {
            anchors.fill: parent
            client: card.window
        }
    }

    Text {
        x: 8
        y: parent.height - 26
        width: parent.width - 16
        elide: Text.ElideRight
        text: card.window ? card.window.caption : ""
        color: Kirigami.Theme.textColor
        font.pixelSize: Kirigami.Theme.defaultFont.pixelSize
    }

    Rectangle {
        visible: card.digit > 0
        anchors.right: parent.right
        anchors.top: parent.top
        anchors.margins: 6
        width: 18
        height: 18
        radius: 9
        color: Kirigami.Theme.highlightColor
        Text {
            anchors.centerIn: parent
            text: card.digit > 0 ? String(card.digit) : ""
            color: Kirigami.Theme.highlightedTextColor
            font.pixelSize: 11
            font.bold: true
        }
    }

    MouseArea {
        id: mouse
        anchors.fill: parent
        hoverEnabled: true
        onClicked: card.chosen()
    }
}
