#!/usr/bin/env bash
#
# Instalação da Escala de Serviço em Ubuntu ou Debian.
#
# Instala o que falta (Docker e o plugin do Compose), prepara o arquivo de
# configuração com senhas próprias, sobe os três containers e espera tudo ficar
# de pé. Pode ser rodado de novo sem medo: o que já existe é respeitado, e o
# .env nunca é sobrescrito.
#
#   sudo ./instalar.sh                 instalação normal, com perguntas
#   sudo ./instalar.sh --sem-perguntas usa os padrões e gera as senhas sozinho
#   PORTA_PUBLICA=8090 sudo -E ./instalar.sh --sem-perguntas    (sem perguntas,
#                                      com valores vindos do ambiente)
#   sudo ./instalar.sh --atualizar     traz a versão nova do git e reconstrói
#   ./instalar.sh --sem-compilar       sobe usando imagens já existentes, sem
#                                      reconstruir (útil em disco apertado)
#   ./instalar.sh --ajuda
#
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$RAIZ"

# ----------------------------------------------------------------- aparência
if [ -t 1 ]; then
  VERDE='\033[0;32m'; AMARELO='\033[0;33m'; VERMELHO='\033[0;31m'
  AZUL='\033[0;36m'; NEGRITO='\033[1m'; FIM='\033[0m'
else
  VERDE=''; AMARELO=''; VERMELHO=''; AZUL=''; NEGRITO=''; FIM=''
fi

passo()  { printf "\n${AZUL}${NEGRITO}==> %s${FIM}\n" "$*"; }
ok()     { printf "    ${VERDE}✓${FIM} %s\n" "$*"; }
aviso()  { printf "    ${AMARELO}!${FIM} %s\n" "$*"; }
erro()   { printf "\n${VERMELHO}${NEGRITO}Erro:${FIM} %s\n\n" "$*" >&2; exit 1; }
info()   { printf "      %s\n" "$*"; }

PERGUNTAR=1
ATUALIZAR=0
COMPILAR=1
for arg in "$@"; do
  case "$arg" in
    --sem-perguntas|-s) PERGUNTAR=0 ;;
    --atualizar|-a)     ATUALIZAR=1 ;;
    --sem-compilar)     COMPILAR=0 ;;
    --ajuda|-h|--help)
      sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) erro "Opção desconhecida: $arg (use --ajuda)" ;;
  esac
done
[ -t 0 ] || PERGUNTAR=0   # sem terminal interativo, não dá para perguntar

perguntar() {  # perguntar "texto" "padrão" -> ecoa a resposta
  local texto="$1" padrao="$2" resposta
  if [ "$PERGUNTAR" -eq 0 ]; then printf '%s' "$padrao"; return; fi
  read -r -p "    $texto [$padrao]: " resposta </dev/tty || resposta=''
  printf '%s' "${resposta:-$padrao}"
}

gerar_senha() { openssl rand -hex 16 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

printf "\n${NEGRITO}Escala de Serviço${FIM}\n"
printf "Instalação para Ubuntu e Debian\n"

# ------------------------------------------------------- 1. conferir o sistema
passo "Conferindo o sistema"

# Root só é necessário para instalar pacote e mexer no serviço do Docker. Se o
# Docker já está instalado e o usuário consegue falar com ele, a instalação
# inteira roda sem privilégio nenhum — e isso importa: em Debian o usuário
# comum costuma ficar fora do sudoers, mas dentro do grupo docker.
SOU_ROOT=0
[ "$(id -u)" -eq 0 ] && SOU_ROOT=1

JA_TEM_TUDO=0
if command -v docker >/dev/null 2>&1 \
   && docker compose version >/dev/null 2>&1 \
   && docker info >/dev/null 2>&1; then
  JA_TEM_TUDO=1
fi

if [ "$SOU_ROOT" -eq 0 ] && [ "$JA_TEM_TUDO" -eq 0 ]; then
  printf "\n${VERMELHO}${NEGRITO}Erro:${FIM} falta instalar o Docker, e isso precisa de privilégio.\n\n" >&2
  printf "  Rode com sudo:        ${NEGRITO}sudo ./instalar.sh${FIM}\n" >&2
  printf "  Sem sudo no usuário?  ${NEGRITO}su -${FIM} e rode de lá, ou peça ao administrador\n" >&2
  printf "                        para instalar o docker e colocar você no grupo:\n" >&2
  printf "                        ${NEGRITO}usermod -aG docker %s${FIM}\n\n" "$(id -un)" >&2
  exit 1
fi

[ -r /etc/os-release ] || erro "Não consegui identificar a distribuição (/etc/os-release ausente)."
# shellcheck disable=SC1091
. /etc/os-release
ID_SISTEMA="${ID:-desconhecida}"
PARENTESCO="${ID_LIKE:-}"
CODENOME="${VERSION_CODENAME:-${UBUNTU_CODENAME:-}}"

# DISTRO é a base usada no repositório do Docker; REPO_OFICIAL diz se dá para
# usá-lo. Derivadas (Kali, Mint, Pop!_OS...) têm codinome próprio, que não
# existe lá — nesses casos vamos pelo pacote da própria distribuição.
REPO_OFICIAL=1
case "$ID_SISTEMA" in
  ubuntu|debian)
    DISTRO="$ID_SISTEMA"
    ok "$PRETTY_NAME"
    ;;
  *)
    if printf '%s' "$PARENTESCO" | grep -qw ubuntu; then
      DISTRO=ubuntu
      # Derivadas do Ubuntu publicam o codinome de origem neste campo.
      if [ -n "${UBUNTU_CODENAME:-}" ]; then CODENOME="$UBUNTU_CODENAME"; else REPO_OFICIAL=0; fi
      ok "$PRETTY_NAME (base Ubuntu)"
    elif printf '%s' "$PARENTESCO" | grep -qw debian; then
      DISTRO=debian
      REPO_OFICIAL=0
      ok "$PRETTY_NAME (base Debian)"
    else
      erro "Este script cobre Ubuntu, Debian e derivadas. Detectei: ${PRETTY_NAME:-$ID_SISTEMA}."
    fi
    ;;
esac
[ -n "$CODENOME" ] || REPO_OFICIAL=0
[ "$REPO_OFICIAL" -eq 1 ] || info "Derivada sem codinome no repositório do Docker: usarei o pacote da distribuição."

for arquivo in docker-compose.yml .env.example api/Dockerfile web/Dockerfile; do
  [ -f "$arquivo" ] || erro "Rode o script de dentro da pasta do projeto (faltou $arquivo)."
done
ok "Arquivos do projeto no lugar"

# Quem chamou o sudo: é essa conta que deve entrar no grupo docker.
USUARIO_REAL="${SUDO_USER:-root}"

# ------------------------------------------------------- 2. pacotes de apoio
if [ "$JA_TEM_TUDO" -eq 1 ] && [ "$SOU_ROOT" -eq 0 ]; then
  ok "Docker e Compose já instalados e acessíveis — seguindo sem privilégio de root"
else
passo "Instalando o que falta"

export DEBIAN_FRONTEND=noninteractive
APT_ATUALIZADO=0
atualizar_apt() { [ "$APT_ATUALIZADO" -eq 1 ] || { apt-get update -qq; APT_ATUALIZADO=1; }; }

FALTANDO=()
for pacote in ca-certificates curl gnupg openssl git; do
  dpkg -s "$pacote" >/dev/null 2>&1 || FALTANDO+=("$pacote")
done
if [ "${#FALTANDO[@]}" -gt 0 ]; then
  info "Instalando: ${FALTANDO[*]}"
  atualizar_apt
  apt-get install -y -qq "${FALTANDO[@]}" >/dev/null
fi
ok "Utilitários básicos prontos"

# ------------------------------------------------------------- 3. Docker
instalar_docker_oficial() {
  install -m 0755 -d /etc/apt/keyrings
  if [ ! -s /etc/apt/keyrings/docker.gpg ]; then
    curl -fsSL "https://download.docker.com/linux/$DISTRO/gpg" \
      | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    chmod a+r /etc/apt/keyrings/docker.gpg
  fi
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/$DISTRO $CODENOME stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io \
    docker-buildx-plugin docker-compose-plugin >/dev/null
}

instalar_docker_da_distro() {
  atualizar_apt
  apt-get install -y -qq docker.io docker-compose-v2 >/dev/null 2>&1 \
    || apt-get install -y -qq docker.io >/dev/null
}

if command -v docker >/dev/null 2>&1; then
  ok "Docker já instalado ($(docker --version | cut -d, -f1))"
else
  passo "Instalando o Docker"
  info "Pode demorar alguns minutos."
  if [ "$REPO_OFICIAL" -eq 1 ]; then
    if ! instalar_docker_oficial; then
      aviso "Repositório oficial indisponível; caindo para o pacote da distribuição."
      instalar_docker_da_distro
    fi
  else
    instalar_docker_da_distro
  fi
  command -v docker >/dev/null 2>&1 || erro "A instalação do Docker não concluiu."
  ok "Docker instalado"
fi

if docker compose version >/dev/null 2>&1; then
  ok "Compose disponível ($(docker compose version --short 2>/dev/null || echo v2))"
else
  passo "Instalando o plugin do Compose"
  apt-get install -y -qq docker-compose-plugin >/dev/null 2>&1 || instalar_docker_da_distro
  docker compose version >/dev/null 2>&1 \
    || erro "O plugin 'docker compose' não ficou disponível. Instale-o e rode o script de novo."
  ok "Compose instalado"
fi

# O serviço precisa estar no ar agora e voltar sozinho depois de um reboot.
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl enable docker >/dev/null 2>&1 || true
  systemctl start docker  >/dev/null 2>&1 || true
fi
docker info >/dev/null 2>&1 || erro \
  "O Docker não está respondendo. Em container LXC do Proxmox, ele precisa de container privilegiado (ou com nesting e keyctl liberados)."
ok "Serviço do Docker no ar"

if [ "$USUARIO_REAL" != "root" ] && ! id -nG "$USUARIO_REAL" | grep -qw docker; then
  usermod -aG docker "$USUARIO_REAL" && \
    aviso "Usuário '$USUARIO_REAL' adicionado ao grupo docker — vale no próximo login."
fi
fi  # fim do bloco que exige root

# ------------------------------------------------------- 4. configuração
passo "Preparando a configuração"

if [ -f .env ]; then
  ok "Arquivo .env já existe — mantido como está"
else
  # Valores já definidos no ambiente viram o padrão da pergunta — é o que
  # permite uma instalação sem perguntas totalmente configurada:
  #   PORTA_PUBLICA=8090 ADMIN_SENHA=... sudo -E ./instalar.sh --sem-perguntas
  # A identidade da OM entra nos rótulos do Boletim Interno, no título da
  # aplicação e no cabeçalho da Previsão. Vale só nesta primeira subida: depois
  # tudo é editável nas telas.
  SIGLA_OM=$(perguntar "Sigla da OM (ex.: 1º B Log)" "${OM_SIGLA:-OM}")
  NOME_OM=$(perguntar "Nome da OM, como sai no cabeçalho dos documentos" \
    "${OM_NOME:-ORGANIZAÇÃO MILITAR}")
  SUBTITULO_OM=$(perguntar "Nome histórico, se houver (deixe vazio se não)" "${OM_SUBTITULO:-}")
  BANCO=$(perguntar "Nome do banco de dados" "${DB_NOME:-escala_db}")
  USUARIO_BD=$(perguntar "Usuário do banco" "${DB_USUARIO:-brigada}")
  SENHA_BD=$(perguntar "Senha do banco" "${DB_SENHA:-$(gerar_senha)}")
  LOGIN_ADMIN=$(perguntar "Login do gerente da escala" "${ADMIN_LOGIN:-brigada}")
  SENHA_ADMIN=$(perguntar "Senha do gerente" "${ADMIN_SENHA:-$SENHA_BD}")
  # Uma porta só: o painel fica em /admin dentro dela. O acesso por VPN libera
  # apenas 80 e 443, então porta extra para o painel não servia a quem precisa
  # editar de fora do quartel.
  PORTA_PUB=$(perguntar "Porta do site (tropa em / e painel em /admin)" "${PORTA_PUBLICA:-80}")
  FUSO=$(perguntar "Fuso horário" "${TZ:-$(cat /etc/timezone 2>/dev/null || echo America/Sao_Paulo)}")

  umask 077
  cat > .env <<ENV
# Gerado por instalar.sh em $(date '+%d/%m/%Y %H:%M')
# Este arquivo fica fora do git. Guarde as senhas em lugar seguro.

OM_SIGLA=$SIGLA_OM
OM_NOME=$NOME_OM
OM_SUBTITULO=$SUBTITULO_OM

DB_NOME=$BANCO
DB_USUARIO=$USUARIO_BD
DB_SENHA=$SENHA_BD
DB_SENHA_ROOT=$(gerar_senha)

ADMIN_LOGIN=$LOGIN_ADMIN
ADMIN_SENHA=$SENHA_ADMIN

JWT_SECRET=$(gerar_senha)$(gerar_senha)
JWT_EXPIRA_SEGUNDOS=43200

PORTA_PUBLICA=$PORTA_PUB

TZ=$FUSO
ENV
  umask 022
  [ "$USUARIO_REAL" != "root" ] && chown "$USUARIO_REAL": .env 2>/dev/null || true
  ok "Arquivo .env criado com senha de root do banco e chave de sessão sorteadas"
fi

# shellcheck disable=SC1091
set -a; . ./.env; set +a
PORTA_PUBLICA="${PORTA_PUBLICA:-80}"

# ------------------------------------------------------------ 5. portas
passo "Conferindo a porta $PORTA_PUBLICA"

porta_ocupada() {
  local porta="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltn "sport = :$porta" 2>/dev/null | tail -n +2 | grep -q . && return 0
  elif command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | grep -qE "[:.]${porta}[[:space:]]" && return 0
  fi
  return 1
}

NOSSOS=$(docker compose ps -q 2>/dev/null | tr '\n' ' ')
for porta in "$PORTA_PUBLICA"; do
  if porta_ocupada "$porta"; then
    if [ -n "${NOSSOS// /}" ]; then
      ok "Porta $porta em uso pela própria Escala de Serviço"
    else
      aviso "Porta $porta já está ocupada por outro serviço."
      info "Libere-a, ou troque PORTA_PUBLICA no arquivo .env e rode de novo."
      QUEM=$(ss -ltnp "sport = :$porta" 2>/dev/null | tail -n +2 | head -1 | sed 's/.*users:(//') || true
      [ -n "${QUEM:-}" ] && info "Quem está lá: $QUEM"
    fi
  else
    ok "Porta $porta livre"
  fi
done

# --------------------------------------------------------- 6. atualização
if [ "$ATUALIZAR" -eq 1 ]; then
  passo "Trazendo a versão mais nova"
  if [ -d .git ]; then
    sudo -u "$USUARIO_REAL" git pull --ff-only 2>/dev/null || git pull --ff-only || \
      aviso "Não consegui atualizar pelo git; seguindo com os arquivos atuais."
    ok "Código atualizado"
  else
    aviso "Esta pasta não é um repositório git; nada a atualizar."
  fi
fi

# ------------------------------------------------------ 7. espaço em disco
passo "Conferindo o espaço em disco"

DIR_DOCKER=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)
LIVRE_MB=$(df -Pm "$DIR_DOCKER" 2>/dev/null | awk 'NR==2{print $4}')
LIVRE_MB=${LIVRE_MB:-0}

# Compilar aqui é o que pesa: fora as imagens finais, o Angular e o Nest puxam
# node_modules inteiro para camadas intermediárias.
if [ "$COMPILAR" -eq 1 ]; then PRECISO_MB=3000; else PRECISO_MB=1200; fi

info "$DIR_DOCKER tem ${LIVRE_MB} MB livres (preciso de cerca de ${PRECISO_MB} MB)"

if [ "$LIVRE_MB" -lt "$PRECISO_MB" ]; then
  aviso "Espaço apertado. A construção costuma falhar no meio quando isso acontece."
  printf "\n      Dá para liberar espaço com:\n"
  printf "        apt-get clean                   cache de pacotes\n"
  printf "        docker builder prune -af        cache de compilações antigas\n"
  printf "        journalctl --vacuum-size=50M    logs do sistema\n"
  printf "        docker image prune -a           imagens que não estão em uso\n\n"
  printf "      Se o disco for pequeno mesmo, construa as imagens noutra máquina e\n"
  printf "      traga prontas, depois suba com ${NEGRITO}./instalar.sh --sem-compilar${FIM}:\n"
  printf "        na outra:  docker save \$(docker compose config --images) | gzip > imagens.tgz\n"
  printf "        aqui:      gunzip < imagens.tgz | docker load\n\n"
  if [ "$LIVRE_MB" -lt $((PRECISO_MB / 2)) ]; then
    erro "Menos da metade do espaço necessário. Libere disco antes de continuar."
  fi
  RESPOSTA=$(perguntar "Tentar assim mesmo? (s/n)" "s")
  case "$RESPOSTA" in [sS]*) ;; *) erro "Instalação interrompida a seu pedido." ;; esac
else
  ok "Espaço suficiente"
fi

# ------------------------------------------------------------- 8. subir
if [ "$COMPILAR" -eq 1 ]; then
  passo "Construindo e subindo a aplicação"
  info "Na primeira vez isto demora: baixa o MySQL e compila as duas interfaces."
  docker compose up -d --build
else
  passo "Subindo a aplicação com as imagens já existentes"
  docker compose up -d
fi

passo "Esperando os serviços ficarem de pé"
saude()    { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$1" 2>/dev/null || echo ausente; }
reinicios() { docker inspect -f '{{.RestartCount}}' "$1" 2>/dev/null || echo 0; }

# "docker compose logs" quer o nome do SERVIÇO (api), não o do container
# (escala-api). Trocar os dois devolve "no such service" justo na hora em que
# se precisa do log, então o diagnóstico sai daqui pronto.
diagnosticar() {
  local container="$1" servico="$2" motivo="$3"
  printf "\n${VERMELHO}${NEGRITO}Erro:${FIM} %s\n" "$motivo" >&2
  printf "\n${NEGRITO}Estado:${FIM} %s · reiniciou %s vez(es)\n" \
    "$(saude "$container")" "$(reinicios "$container")" >&2
  if [ "$(reinicios "$container")" -gt 0 ]; then
    printf "\n%s\n" "O container está subindo e caindo em laço: o processo morre logo no começo." >&2
    printf "%s\n" "Quase sempre é o banco recusando a conexão (usuário ou senha do .env diferentes" >&2
    printf "%s\n" "dos que o volume do MySQL já tinha) ou falta de memória." >&2
  fi
  printf "\n${NEGRITO}Últimas 40 linhas do log de %s:${FIM}\n" "$servico" >&2
  docker compose logs --tail 40 --no-color "$servico" >&2 2>/dev/null \
    || docker logs --tail 40 "$container" >&2 2>/dev/null \
    || printf "  (não foi possível ler o log)\n" >&2
  printf "\n${NEGRITO}Para acompanhar:${FIM}  docker compose logs -f %s\n\n" "$servico" >&2
  exit 1
}

# O MySQL só cria o usuário da aplicação na PRIMEIRA vez que o volume é
# inicializado. Se houve uma tentativa de instalação antes, o volume guarda a
# senha antiga e o .env novo traz outra: o banco sobe saudável, a API tenta
# entrar por 60s (20 tentativas), desiste, reinicia — e fica nesse laço. É o
# modo de falhar mais comum aqui, então conferimos e consertamos na hora.
testar_credenciais() {
  # A senha vai por MYSQL_PWD para não aparecer na linha de comando do cliente.
  docker exec -e MYSQL_PWD="$2" escala-db \
    mysql -u"$1" -e 'SELECT 1' "$DB_NOME" >/dev/null 2>&1
}

conferir_banco() {
  printf "    %-12s " "credenciais"
  if testar_credenciais "${DB_USUARIO:-brigada}" "$DB_SENHA"; then
    printf "${VERDE}ok${FIM}\n"; return 0
  fi

  if ! testar_credenciais root "$DB_SENHA_ROOT"; then
    printf "${VERMELHO}incompatíveis${FIM}\n"
    printf "\n${VERMELHO}${NEGRITO}Erro:${FIM} %s\n\n" \
      "Nem o usuário da aplicação nem o root entram no banco." >&2
    cat >&2 <<'TXT'
O volume de dados do MySQL (dados-mysql) foi criado por uma instalação
anterior, com outras senhas. O MySQL só lê MYSQL_USER/MYSQL_PASSWORD quando
inicializa o volume vazio, então o .env novo não tem efeito sobre ele.

Dois caminhos:

  1. Recuperar o .env da instalação anterior e usá-lo no lugar deste.

  2. Apagar o volume e começar do zero — APAGA TODA A ESCALA JÁ GRAVADA.
     Se esta é a primeira instalação e não há nada dentro, é o caminho certo:

         docker compose down -v
         ./instalar.sh

Gere um backup antes, se houver dados: Parâmetros -> Backup e restauração,
ou  docker exec escala-db mysqldump -u root -p SENHA_ANTIGA escala_db > bkp.sql
TXT
    exit 1
  fi

  printf "${AMARELO}corrigindo${FIM}\n"
  aviso "O usuário '${DB_USUARIO:-brigada}' não entrava com a senha do .env — ajustando pelo root."
  docker exec -i -e MYSQL_PWD="$DB_SENHA_ROOT" escala-db mysql -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NOME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USUARIO:-brigada}'@'%' IDENTIFIED BY '${DB_SENHA}';
ALTER USER '${DB_USUARIO:-brigada}'@'%' IDENTIFIED BY '${DB_SENHA}';
GRANT ALL PRIVILEGES ON \`${DB_NOME}\`.* TO '${DB_USUARIO:-brigada}'@'%';
FLUSH PRIVILEGES;
SQL
  if testar_credenciais "${DB_USUARIO:-brigada}" "$DB_SENHA"; then
    ok "Credenciais do banco acertadas"
    # A API pode estar no meio do laço de reinício: reinicia já com o acesso bom.
    docker compose restart api >/dev/null 2>&1 || true
  else
    erro "Não consegui acertar as credenciais do banco. Veja:  docker compose logs db"
  fi
}

# container:serviço — os dois nomes são diferentes e cada comando quer o seu.
for par in escala-db:db escala-api:api escala-web:web; do
  container="${par%%:*}"; servico="${par##*:}"
  printf "    %-12s " "$container"
  pronto=0
  for _ in $(seq 1 90); do
    estado=$(saude "$container")
    case "$estado" in
      healthy|running) printf "${VERDE}%s${FIM}\n" "$estado"; pronto=1
                       # Com o banco de pé, confere o acesso antes de esperar a API.
                       [ "$servico" = db ] && conferir_banco
                       break ;;
      ausente|exited)  printf "${VERMELHO}%s${FIM}\n" "$estado"
                       diagnosticar "$container" "$servico" "O container $container não subiu." ;;
      *) printf "."; sleep 2 ;;
    esac
  done
  [ "$pronto" -eq 1 ] || {
    printf "${VERMELHO}tempo esgotado${FIM}\n"
    diagnosticar "$container" "$servico" "O container $container não ficou pronto a tempo."; }
done

# ------------------------------------------------------- 9. conferência final
passo "Conferindo o atendimento"
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
IP="${IP:-localhost}"

testar() {
  local url="$1" esperado="$2" nome="$3" codigo
  codigo=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url" || echo 000)
  if [ "$codigo" = "$esperado" ]; then ok "$nome"; else aviso "$nome respondeu $codigo (esperado $esperado)"; fi
}
testar "http://127.0.0.1:${PORTA_PUBLICA}/"                      200 "Tela da tropa"
testar "http://127.0.0.1:${PORTA_PUBLICA}/api/publico/cabecalho" 200 "API pública"
testar "http://127.0.0.1:${PORTA_PUBLICA}/admin/"                200 "Painel do brigada em /admin"
# 401 e não 404: a gestão existe na mesma porta do site e é o login que a
# protege. O que não pode é responder 200 sem token.
testar "http://127.0.0.1:${PORTA_PUBLICA}/api/militares"         401 "Gestão exige login"

# ------------------------------------------------------------ 10. resumo
PORTA_SUFIXO=""
[ "$PORTA_PUBLICA" != "80" ] && PORTA_SUFIXO=":$PORTA_PUBLICA"

printf "\n${VERDE}${NEGRITO}Instalação concluída.${FIM}\n\n"
printf "  ${NEGRITO}Escala da tropa${FIM}   http://%s%s\n" "$IP" "$PORTA_SUFIXO"
printf "  ${NEGRITO}Painel do brigada${FIM} http://%s%s/admin\n" "$IP" "$PORTA_SUFIXO"
printf "      usuário: ${NEGRITO}%s${FIM}\n" "${ADMIN_LOGIN:-brigada}"
printf "      senha:   a que você informou (está no arquivo .env)\n\n"
printf "  ${AMARELO}Troque a senha no primeiro acesso, em Parâmetros.${FIM}\n\n"
printf "  Primeiros passos estão na aba ${NEGRITO}Tutorial${FIM} dentro do painel.\n\n"
printf "  Comandos do dia a dia, de dentro desta pasta:\n"
printf "    docker compose logs -f api     acompanhar o servidor\n"
printf "    docker compose restart         reiniciar\n"
printf "    docker compose down            parar (os dados ficam guardados)\n"
printf "    sudo ./instalar.sh --atualizar atualizar para a versão nova\n\n"
printf "  Cópia de segurança do banco:\n"
printf "    docker exec escala-db mysqldump -u root -p\"\$DB_SENHA_ROOT\" %s > escala.sql\n\n" "${DB_NOME:-escala_db}"
