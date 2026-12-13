#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${BACKUP_RECIPIENT:?Configura la clave pública de age}"

backup() (
  local day archive partial scratch
  day="$(date +%F)"
  archive="/backups/relochecador-${day}.sqlite.age"
  exec 9>/backups/.backup.lock || return 1
  flock 9 || return 1
  if [[ -s "$archive" ]]; then
    return
  fi
  partial="$(mktemp "/backups/.relochecador-${day}.XXXXXX")" || return 1
  scratch="$(mktemp -d)" || { rm -f -- "$partial"; return 1; }
  trap 'rm -f -- "$partial" "$scratch/snapshot.sqlite"; rmdir -- "$scratch"' EXIT
  if ! node dist/sqlite-backup.js "$scratch/snapshot.sqlite" ||
    ! age --encrypt --recipient "$BACKUP_RECIPIENT" "$scratch/snapshot.sqlite" > "$partial"; then
    return 1
  fi
  mv -- "$partial" "$archive" || return 1
  printf 'Respaldo cifrado listo: %s\n' "$archive"
)

case "${1:-schedule}" in
  once) backup ;;
  schedule)
    hour="${BACKUP_HOUR:-3}"
    if [[ ! "$hour" =~ ^([0-9]|1[0-9]|2[0-3])$ ]]; then
      printf 'BACKUP_HOUR debe estar entre 0 y 23\n' >&2
      exit 2
    fi
    while true; do
      current_hour="$(date +%H)"
      if (( 10#$current_hour >= hour )); then
        backup || printf 'Falló el respaldo diario. Se reintentará en un minuto.\n' >&2
      fi
      sleep 60
    done
    ;;
  *) printf 'Uso: sqlite-backup [schedule|once]\n' >&2; exit 2 ;;
esac
