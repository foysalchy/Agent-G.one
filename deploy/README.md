# AigentG ke VPS-e chalano (24/7)

## Ki lagbe
- VPS: Ubuntu 24.04, kompokkhe 2 CPU, 4 GB RAM (2 GB-teo hobe, script swap banay), 40 GB disk
- (Ichchamoto) ekta domain ba subdomain, jemon `agent.apnardomain.com`. Na thakle IP theke free address hoy.
- GitHub repository: code oikhane thakbe

## Server-e age theke website thakle (nginx / Apache), domain chara
Script nije bujhe nibe, ar app ta `http://SERVER_IP/agent` address-e bosabe. Onno website, firewall ar server-er Node-e hat dey na.
App thake `/opt/aigentg`-e. **`/var/www/html`-er bhitore app rakhben na**, noile `.env` o database bairer keu namate pare.

```bash
curl -fsSLO https://raw.githubusercontent.com/foysalchy/Agent-G.one/main/deploy/vps-setup.sh
```

```bash
sudo bash vps-setup.sh
```

Proshno gulo: repository (Enter), path (`/agent`, Enter).
Savdhan: IP diye `http` mane password ar API key encryption chara jay. Mic, voice ar screen share `http`-te kaj kore na.

## Dhap 1: Code GitHub-e tulun (PC theke, ekbar)

Repository ta **Private** kore nin: GitHub -> repository -> Settings -> Danger Zone -> Change visibility.

```powershell
git add .
```

```powershell
git status --short
```

List-e `prisma/dev.db`, `.env` ba `workspace/` **thaka cholbe na**.

```powershell
git commit -m "AigentG first version"
```

```powershell
git branch -M main
```

```powershell
git remote add origin https://github.com/foysalchy/Agent-G.one.git
```

```powershell
git push -u origin main
```

## Dhap 2: PC-r data niye jete chaile (project, lead, email setting)

PC-te app bondho korun, tarpor:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\pack-data.ps1
```

```powershell
scp aigentg-data.tar.gz root@YOUR_SERVER_IP:/root/
```

```powershell
Remove-Item aigentg-data.tar.gz
```

Notun kore shuru korte chaile ei dhap bad din.

## Dhap 3: Domain (thakle)
Domain-er DNS-e ekta **A record** din: nam `agent`, value VPS-er IP.

## Dhap 4: Setup file chalan

```powershell
scp deploy\vps-setup.sh root@YOUR_SERVER_IP:/root/
```

```powershell
ssh root@YOUR_SERVER_IP
```

Server-er bhitore (eta Linux command):

```bash
sudo bash /root/vps-setup.sh
```

Script duto proshno korbe: repository (Enter dilei hobe) ar domain (na thakle Enter).
Repository private hole ekta key dekhabe: GitHub -> repository -> Settings -> Deploy keys -> Add deploy key -> paste -> Save (write access din na), tarpor Enter.

## Dhap 5: Prothom login
- Script sheshe je address dekhay (`https://...`) sheta khulun.
- PC-r data niye gele age-r email/password diyei login.
- Notun server hole **sathe sathe** account khulun: shudhu prothom account-ta khola jay.
- Settings -> AI models: API key din (data na anle). Settings -> Connections: email (SMTP/IMAP).
- Settings -> Automation: Autopilot on korun, **"Start every day at"** time din. Notun company/project khulleo eki kaj.

Eto tukui. PC bondho thakleo kaj cholbe; server restart hole app nijei chalu hoy.

## Porer kaj
| Kaj | Command (server-e) |
|---|---|
| Obostha dekha | `systemctl status aigentg` |
| Log dekha | `journalctl -u aigentg -f` |
| Restart | `systemctl restart aigentg` |
| Notun code update (age PC theke push) | `sudo bash /opt/aigentg/app/deploy/vps-setup.sh` |
| Ekhoni backup | `sudo /usr/local/bin/aigentg-backup` |

Backup protidin `/var/backups/aigentg`-e hoy (shesh 7 ta). Mashe ekbar nijer PC-te namiye rakhun.

## Mone rakhben
- Ek somoye **ek jaygay** app chalaben (PC ba VPS). Duto cholle eki lead-e duibar mail jabe.
- Kichu VPS company mail port (465/587) bondho rakhe; mail na gele tader support-e khulte bolun.
- Google Maps theke lead khoja server IP theke majhe majhe block hote pare.
- Google account connect korle Google Cloud-e redirect address `https://APNAR_DOMAIN/api/google/callback` jog korun.
- Team-er notun keu account khulbe: `/opt/aigentg/app/.env`-e `ALLOW_SIGNUP=true` kore restart, account khola hole abar `false`.
- Shokto password din; AI company-r account-e khoroch-er limit set kore rakhun.
