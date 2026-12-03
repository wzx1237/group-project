#!/usr/bin/env bash
#
#   sudo ./setup-rhel9.sh
#
# All-in-one setup helper for GradeFlow on a Red Hat Enterprise Linux (RHEL) 9.8 VirtualBox VM.
# Configures swap, SELinux, firewalld, executes install.sh, and seeds sample data.
#

set -euo pipefail

if [ "$EUID" -ne 0 ]; then
  echo "ERROR: Please run this script with sudo:"
  echo "  sudo ./setup-rhel9.sh"
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

echo "======================================================================"
echo "         GradeFlow Automated Installer for RHEL 9.8 VM                "
echo "======================================================================"

# -----------------------------------------------------------------------------
# 1. User prompts
# -----------------------------------------------------------------------------
read -rp "Enter Instructor Directory ID (e.g. jdoe): " INSTRUCTOR_ID
[ -n "$INSTRUCTOR_ID" ] || { echo "ERROR: Directory ID cannot be empty." >&2; exit 1; }

read -rp "Enter Instructor Full Name (e.g. Jane Doe): " INSTRUCTOR_NAME
[ -n "$INSTRUCTOR_NAME" ] || { echo "ERROR: Instructor name cannot be empty." >&2; exit 1; }

DOMAIN="gradeflow.test"
echo ""
echo "Configuration summary:"
echo "  - Directory:   $ROOT"
echo "  - Domain:      $DOMAIN"
echo "  - Instructor:  $INSTRUCTOR_ID ($INSTRUCTOR_NAME)"
echo ""
read -rp "Proceed with installation? [y/N] " CONFIRM
case "${CONFIRM,,}" in
  y|yes) ;;
  *) echo "Installation aborted."; exit 0 ;;
esac

# -----------------------------------------------------------------------------
# 2. Swap Space Check (Prevents Out-Of-Memory errors during Next.js build)
# -----------------------------------------------------------------------------
echo ""
echo "==> [Step 1/5] Checking swap memory..."
TOTAL_SWAP="$(free -m | awk '/^Swap:/ {print $2}')"
if [ "$TOTAL_SWAP" -lt 1024 ]; then
  echo "    Low swap detected ($TOTAL_SWAP MB). Creating a 2GB swapfile..."
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    if ! grep -q '/swapfile' /etc/fstab; then
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
    echo "    Swap created and activated."
  else
    swapon /swapfile 2>/dev/null || true
  fi
else
  echo "    Sufficient swap detected ($TOTAL_SWAP MB)."
fi

# -----------------------------------------------------------------------------
# 3. SELinux & Firewall configuration
# -----------------------------------------------------------------------------
echo ""
echo "==> [Step 2/5] Configuring SELinux and Firewalld..."
if command -v setsebool >/dev/null 2>&1; then
  echo "    Allowing web reverse proxies to connect to local ports (SELinux)..."
  setsebool -P httpd_can_network_connect 1 2>/dev/null || true
fi

if command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld; then
  echo "    Opening ports 80, 443, 3000, 8000 in firewalld..."
  firewall-cmd --quiet --permanent --add-service=http --add-service=https 2>/dev/null || true
  firewall-cmd --quiet --permanent --add-port=3000/tcp --add-port=8000/tcp 2>/dev/null || true
  firewall-cmd --quiet --reload 2>/dev/null || true
fi

# -----------------------------------------------------------------------------
# 4. Run Core Installer (install.sh)
# -----------------------------------------------------------------------------
echo ""
echo "==> [Step 3/5] Running core installer (install.sh)..."
chmod +x "$ROOT/install.sh"
"$ROOT/install.sh" --domain "$DOMAIN" --instructor "$INSTRUCTOR_ID" --instructor-name "$INSTRUCTOR_NAME"

# -----------------------------------------------------------------------------
# 5. Database Seed (Course, Assignments, Staff, Students)
# -----------------------------------------------------------------------------
echo ""
echo "==> [Step 4/5] Seeding initial course database..."
VENV_PY="$ROOT/backend/.venv/bin/python"
if [ -x "$VENV_PY" ]; then
  (cd "$ROOT/backend" && runuser -u gradeflow -- "$VENV_PY" -m app.seed)
else
  echo "    WARNING: backend/.venv/bin/python not found, skipping app.seed."
fi

# -----------------------------------------------------------------------------
# 6. Verification
# -----------------------------------------------------------------------------
echo ""
echo "==> [Step 5/5] Verifying systemd services..."
for svc in gradeflow-backend gradeflow-frontend gradeflow-caddy; do
  if systemctl is-active --quiet "$svc"; then
    echo "    [ACTIVE] $svc"
  else
    echo "    [FAILED] $svc (check 'journalctl -u $svc -n 50')"
  fi
done

echo ""
echo "======================================================================"
echo "               GradeFlow Installation Complete!                       "
echo "======================================================================"
echo "Next steps on your Windows Host machine:"
echo "  1. Add this entry to C:\\Windows\\System32\\drivers\\etc\\hosts :"
echo "     127.0.0.1 gradeflow.test"
echo ""
echo "  2. Open your web browser to:"
echo "     https://gradeflow.test   (or http://gradeflow.test:3000)"
echo ""
echo "  3. To check logs in the VM at any time:"
echo "     sudo journalctl -u gradeflow-backend -u gradeflow-frontend -f"
echo "======================================================================"
