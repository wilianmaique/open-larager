## Novidades

- Cadastre, edite, ative ou remova domínios com o Nginx em execução. O app valida as regras e recarrega o Nginx e o Caddy quando suas configurações mudam.
- Ao cadastrar um domínio habilitado, o app solicita autorização do Windows para atualizar o arquivo `hosts`. Se você cancelar, o domínio continua salvo e o botão **Aplicar hosts** permite tentar novamente. Também é possível abrir o arquivo no editor padrão.
- O catálogo do PHP para Windows x64 inclui as versões 8.5.13, 8.4.28, 8.3.37 e 8.2.36 e mantém as quatro revisões anteriores. Se o PHP mover um ZIP para o arquivo oficial, o instalador tenta esse endereço e verifica o mesmo SHA-256.
- O Python portátil passa a oferecer instalação por versão, integração opcional com o PATH, pip e criação de ambientes virtuais.
- O título da janela e a barra lateral mostram a versão do aplicativo. O rodapé da página de configurações foi removido.

## Downloads para Windows 11 x64

- **`windows-x64-setup.exe`**: instalador do Open Larager para o usuário atual.
- **`windows-x64-portable.zip`**: extraia tudo em uma pasta gravável e abra `open-larager.exe`. O arquivo `larager.portable` já está incluído.
- **`SHA256SUMS.txt`**: hashes SHA-256 dos dois downloads. Compare com `Get-FileHash <arquivo> -Algorithm SHA256` no PowerShell.

WebView2 Runtime deve estar instalado. Alguns pacotes opcionais exigem o Microsoft Visual C++ Redistributable x64. PHP, bancos e servidores são baixados somente quando selecionados no app.

**Assinatura Authenticode ainda não configurada neste workflow.** Os artefatos gerados não são assinados; SHA-256 verifica integridade e não substitui assinatura de código. O Windows pode exibir avisos de segurança.

## Validação pendente antes de publicar

- [ ] Testar o executável deste release em Windows 11 x64, numa sessão padrão com WebView2 instalado: `pnpm test:desktop --smoke <caminho-do-open-larager.exe>`. Registrar o resultado nestas notas.
- [ ] Concluir as verificações de instalação, atualização e preservação de dados de `docs/releasing.md`.

O CI verifica a interface no navegador, os testes Rust, o Clippy e a compilação do instalador. O teste interativo do desktop exige uma sessão sem elevação; o runner Windows do GitHub usa administrador com UAC desabilitado.

<!-- Antes de publicar: revise docs/releasing.md, registre os testes manuais e de serviços reais realizados, as versões do catálogo e eventuais mudanças de dados. Revise a informação de assinatura se substituir os arquivos por versões assinadas e regenere SHA256SUMS.txt. -->
