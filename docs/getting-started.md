# Getting started

[Documentation home](README.md) · [User guide](user-guide.md) · [Troubleshooting](troubleshooting.md)

This tutorial takes you from opening Schematica to exporting your first design
review. You do not need an account, a model-provider key or hardware to follow it.
You will use an illustrative UART connection: a serial link between parts.

## 1. Open the editor

Open [Schematica](https://schematica.bionicloud.net/). To run on your computer instead,
follow [local setup](development.md#run-the-application); the tutorial is the
same there.

The guide uses English control names. Choose **EN** if the interface is currently
Chinese. Many toolbar buttons use icons: hover over one to read its name. In a
narrow window the labelled buttons, such as **Examples** and **Review**, show
only their icons too.

An empty board shows a start card. Its first line says what Schematica is for:
drawing, reviewing and sharing architecture across embedded hardware, networks
and the security incidents that cross them. It then asks **What are you
drawing?** and lists ways to begin. This tutorial follows the hardware path;
[network and security starts](#other-starts-network-and-security) are at the end.

| Area | What it is for |
| --- | --- |
| Top toolbar | Board title, drawing tools, zoom, save/open, examples, checks and exports |
| Left palette | Choose the board mode (Hardware, Network or Security), search for parts and create your own under **My parts**. **Team reviews** appears here when the server enables it |
| Center canvas | Arrange parts and draw their connections |
| Right properties panel | Edit the currently selected part, wire, note or group |
| Review button | Beside BOM. Opens on **Readiness** (is the board ready for an interface review?), then the review package, technical report, interface declarations and revisions |

Press **F** to fit the diagram. If the palette is hidden, press **B**. If the
right panels are hidden, press **P**. Click outside a text field before using
these shortcuts.

**On a phone** Schematica opens to view and present, not to edit, so follow
this tutorial on a tablet or a computer. A phone shows the board title on top
and **Open**, **Fit**, **Present**, **Replay** and **Review** along the bottom
(one bar across the top when the phone is turned sideways). Use **Open** for an
example, a saved `.schematica.json` file or another project on the phone; a
share link opens straight away. Drag with one finger to pan, pinch to zoom and
double-tap to zoom in. Tap a part or a wire to read its details. **Present**
plays the board's story and **Replay** plays an incident rebuilt from a log;
they appear only when the board has one. **Review** lists the readiness verdict
and every design-rule finding, and **Show** frames the parts a finding is
about. Nothing you do on a phone changes the board. See
[Phone layout](editor-reference.md#phone-layout) for details.

## 2. Protect any existing work

If a board is already open, use **Save** (the floppy-disk icon in the toolbar), or **Ctrl+S** on Windows
and Linux / **Cmd+S** on macOS. Keep the downloaded `.schematica.json` file.

The walkthrough also saves a recovery revision before replacing the board. If
it reports that this revision could not be saved, keep your file copy and use
[the recovery instructions](troubleshooting.md#saving-and-recovery) before retrying.

## 3. Load the review example

Open **Examples → Guided walkthrough** (marked *Hardware, UART*), or choose
**Guided walkthrough (hardware, UART)** on the empty board's start card. The
walkthrough panel opens. Choose **Start UART review walkthrough** and wait for
the board to load. You should see a chain of serial-interface parts and
**Ready for interface review** in the guide.

The reference declares all of the information needed for these checks. Its
numbers are teaching assumptions, not ratings for a particular physical device.

## 4. Introduce a problem and find it

Choose **Introduce rate mismatch**, then **Run checks** in the guide.

The first receiver is now declared to support **9,600 bit/s**, while the
connection requires **115,200 bit/s**. Inspect the bandwidth finding. The guide
should now say **Not ready for interface review**.

A wire can look perfectly connected while its declared requirements are
incompatible. The check makes that difference visible.

## 5. Repair the declaration

1. Close the check dialog with **Escape** or its close control.
2. Choose **Repair UART interface** in the walkthrough panel.
3. In the interface form, find **To endpoint capabilities**.
4. Change that section's **Bandwidth (bit/s)** from `9600` to `115200`.
5. Choose **Save interface**, then close the Review dialog.
6. Choose **Run checks** again.

The guide should return to **Ready for interface review**. In a real design,
change a capability only when you have a source that supports the new value;
otherwise change the design or its requirements. Here you are restoring the
example's declared teaching contract.

## 6. Export and save

Close the check dialog, then choose **Export review package** in the guide.
Open the downloaded HTML file in your browser. It contains the diagram, findings,
interface information and downloadable design data. This is the file to give a
colleague who wants to inspect your review without running the editor.

Also use **Save** to keep a `.schematica.json` file for continued editing.
An exported image is useful in a slide or document, but it is not a substitute
for that editable file.

## 7. Try Undo, then return to your work

Choose **Undo** in the guide. The mismatched declaration returns, and readiness
becomes incomplete again. Undo once more to restore the original contract before
the mismatch was introduced. Exporting the review did not add an undo step.

To recover the board you had before the tutorial, choose **Restore a revision** in
the walkthrough panel, or **Review → Revisions**. Find the recovery snapshot with your
previous board's title and choose **Restore**. You can also use **Open** (the folder icon beside **Save**) to load
the `.schematica.json` file you saved at the start.

## Next: draw your own board

Follow [Build and edit a board](user-guide.md#build-and-edit-a-board) to create a
controller-and-sensor sketch. Or choose **Examples → Guided walkthrough → Load sensor starter**
to explore a larger example. That starter has undeclared interface details;
a drawing with no blocking design finding can still need interface review.

Keep these three actions separate: **Save** preserves editable work, **Check**
examines declared design information, and **Export** prepares a handoff.

## Other starts: network and security

The same editor draws networks and security incidents; the board mode only
changes which parts and examples come first, and every feature stays available.

**Network topology.** On the empty board choose **Network**. Open **Examples →
Three-Tier Web App (DMZ)** or **Cloud VPC** to start from a
complete site, or search the palette for `router`, `switch`, `firewall` and
`server`. Record IP addresses and DNS names in Properties; **Check** reports
two hosts sharing an IP address. **Review → Readiness** treats interface
declarations as optional on a network board, so an undeclared link is not a
failed review. Hand the result over with **Present → Export…** (PNG, SVG, PDF
or Interactive HTML) or **Save**.

**Security incident or CVE.** On the empty board choose **Security**; its two
key-free builds move to the front of the start card:

- **Explain a CVE (no API key)**: type an id such as `CVE-2021-44228`. Only the
  id leaves the browser, and the board gets a five-step story.
- **Rebuild an incident from a log (no API key)**: the dialog shows the log
  format and offers **Download a sample log**; then **Choose log file…**. The
  log is rebuilt in the browser.

On a rebuilt log, **Present → Replay incident** plays the log on its own clock,
lighting parts as the attacker reaches them. **Present → Present story** is the
guided tour through the board's story steps. See
[Explain an attack or incident](user-guide.md#explain-an-attack-or-incident).
