#!/bin/bash
# Script rulat după instalarea pachetului .deb (înlocuiește șablonul implicit electron-builder).

if type update-alternatives 2>/dev/null >&1; then
    if [ -L '/usr/bin/catedra' -a -e '/usr/bin/catedra' -a "`readlink '/usr/bin/catedra'`" != '/etc/alternatives/catedra' ]; then
        rm -f '/usr/bin/catedra'
    fi
    update-alternatives --install '/usr/bin/catedra' 'catedra' '/opt/Catedra/catedra' 100 || ln -sf '/opt/Catedra/catedra' '/usr/bin/catedra'
else
    ln -sf '/opt/Catedra/catedra' '/usr/bin/catedra'
fi

# chrome-sandbox are nevoie de drepturi SUID root. Șablonul implicit testa „user namespaces” rulând ca root,
# unde testul reușește mereu, și scotea SUID-ul – dar pe Ubuntu 24.04+ (AppArmor) utilizatorii obișnuiți
# nu au voie să folosească user namespaces, iar aplicația se oprea cu „SUID sandbox helper … not configured correctly”.
# Setăm mereu SUID, la fel ca Google Chrome.
chown root:root '/opt/Catedra/chrome-sandbox' || true
chmod 4755 '/opt/Catedra/chrome-sandbox' || true

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi
if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi
