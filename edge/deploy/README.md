# Deployment files for the kit's operating system

**None of these files has been run on real hardware or on a real Linux image.** They are starting points written from
general knowledge of systemd, chrony and NetworkManager. Read each one, adapt it to your board and image, and test on the bench
(see docs/HARDWARE-SOFTWARE.md, "Verify on hardware") before relying on it.

| File | Purpose |
|---|---|
| `fetena-kit.service` | Runs `fetena-edge run` at boot as an unprivileged user, restarts it if it dies, and gives it time to save a test on shutdown |
| `fetena-base.service` | Same, for the yard base station (`fetena-edge base`) |
| `chrony-gnss.conf` | Disciplines the system clock from the receiver's PPS pulse, with a network fallback |
| `fetena-network-dispatcher` | NetworkManager dispatcher script that writes `unmetered` or `metered` to `/run/fetena/network`, which the uploader reads to decide whether video may go |
| `99-fetena-devices.rules` | udev rules that give the receiver and OBD adapter stable names (you must fill in your devices' IDs) |

Install sketch (as root, on the kit):

```bash
useradd --system --create-home --home-dir /var/lib/fetena fetena
usermod -aG dialout,gpio fetena          # serial ports and GPIO value files
install -m 0644 fetena-kit.service /etc/systemd/system/
install -m 0755 fetena-network-dispatcher /etc/NetworkManager/dispatcher.d/90-fetena
systemctl daemon-reload && systemctl enable --now fetena-kit
```
