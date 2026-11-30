# Conversor de Partitura

Site estático para converter partituras em PDF para MusicXML diretamente no navegador e estudar o resultado como partitura, tablatura de violão e áudio sincronizado.

## Estado atual

- ✅ PDF.js renderiza todas as páginas do PDF em alta resolução.
- ✅ MusicXML pode ser aberto, visualizado e reproduzido com alphaTab (`ScoreTab`).
- ✅ Controles de reprodução, parada, velocidade e download do MusicXML.
- ✅ ONNX Runtime Web configurado para WebGPU com fallback para WebAssembly.
- ✅ Os seis modelos ONNX oficiais do HOMR estão hospedados no próprio repositório e o carregador inclui segmentação, encoder, decoder, relação de pautas, junção horizontal e reconhecimento numérico.
- ✅ Inferência real do modelo de segmentação no navegador, em blocos de 320×320, com WebGPU/WASM e sobreposição visual das classes detectadas na primeira página.
- ✅ Reconstrução inicial das pautas por projeção das linhas segmentadas, agrupamento em conjuntos de cinco linhas e marcação visual das regiões candidatas.
- ✅ Recorte, centralização, normalização `(x − 0,7931) / 0,1738` e execução do encoder HOMR no formato `[1, 1, 256, 1280]` para cada pauta candidata.
- ✅ Decoder autoregressivo com os 32 caches KV, seis ramos de tokens, vocabulário oficial e parada por EOS.
- ✅ Decodificação sequencial de todas as pautas candidatas e serialização MusicXML experimental no navegador, com abertura automática no alphaTab e download habilitado.
- ✅ Notas associadas explicitamente a `voice 1`/`staff 1`, divisão automática em compassos 4/4 e preenchimento de pausas para manter medidas válidas no importador alphaTab.
- ℹ️ O decoder é executado em WASM porque o kernel WebGPU `SkipLayerNormalization` do ONNX Runtime Web 1.21 é incompatível com as formas dinâmicas deste checkpoint. Segmentação e encoder continuam usando WebGPU quando disponível.
- 🚧 O porte do pré/pós-processamento do HOMR para JavaScript ainda está pendente.

Na versão pública, o botão carrega e valida os seis modelos. Em seguida, informa que o pré/pós-processamento ainda está em desenvolvimento. Isso distingue a disponibilidade dos pesos da implementação do pipeline completo.

> **Importante:** os pesos ONNX não são, sozinhos, um conversor PDF → MusicXML. O HOMR também executa segmentação estrutural, reconstrução e dewarp de pautas, modelos auxiliares, decodificação transformer autoregressiva e um gerador MusicXML extenso. A interface não simula uma conversão: ela informa claramente quando os modelos foram carregados, mas o pipeline restante ainda não foi portado.

## Arquitetura

1. **PDF.js** transforma cada página em um `<canvas>` com escala 2,25×.
2. **ONNX Runtime Web** carrega modelos HOMR usando WebGPU, quando disponível, ou WASM.
3. **Pipeline HOMR em JavaScript** (próxima etapa) deverá portar o comportamento equivalente aos módulos Python de segmentação, detecção/relação de pautas, encoder/decoder e `homr/music_xml`.
4. **alphaTab** importa o MusicXML e renderiza notação + tablatura, com sintetizador de áudio no navegador.

Todo o PDF permanece no dispositivo do visitante. A rede é usada apenas para baixar bibliotecas, SoundFont e pesos dos modelos.

## Executar localmente

O projeto precisa ser servido por HTTP(S); abrir `index.html` diretamente como `file://` pode bloquear módulos, workers e WebAssembly.

```bash
python -m http.server 8000
```

Depois, abra `http://localhost:8000`. Python só é uma opção para desenvolvimento local; visitantes do GitHub Pages não instalam nada.

## Modelos ONNX

Na seção “Configuração dos modelos HOMR”, informe a URL base pública dos pesos. Para arquivos grandes, crie um **Model Repository público no Hugging Face Hub** e use URLs assim:

```text
https://huggingface.co/SEU_USUARIO/SEU_MODELO/resolve/main/
```

Mantenha os nomes de arquivo mostrados na interface ou ajuste-os conforme a versão do HOMR usada. O host precisa permitir CORS. Para estabilidade, prefira fixar uma revisão/commit no lugar de `main` quando publicar uma versão de produção.

O GitHub bloqueia arquivos individuais acima de 100 MiB, e o GitHub Pages recomenda repositórios/sites menores que 1 GB. Git LFS não é ideal para baixar pesos em uma página pública; Hugging Face Hub é a opção recomendada aqui.

## Próximas etapas para completar a conversão

1. Fixar uma versão do HOMR e baixar também os modelos auxiliares de relação de pautas e reconhecimento numérico.
2. Portar exatamente o pré-processamento e comparar tensors com a implementação Python em imagens de teste.
3. Portar a reconstrução de pautas, recortes e dewarp.
4. Implementar a decodificação autoregressiva com KV-cache e o vocabulário do checkpoint.
5. Portar `homr/music_xml` e criar testes dourados comparando o XML gerado.
6. Mover inferência para Web Workers e armazenar pesos em cache (IndexedDB/Cache API).

## Créditos e licença

Este projeto é baseado no [HOMR](https://github.com/liebharc/homr), de Christoph Liebhauser e contribuidores, e preserva sua licença **GNU Affero General Public License v3.0**. Também utiliza [PDF.js](https://mozilla.github.io/pdf.js/), [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) e [alphaTab](https://www.alphatab.net/), cada qual sob sua própria licença.

O código deste repositório é distribuído sob a [AGPL-3.0](LICENSE). Ao publicar alterações em um serviço acessível por rede, disponibilize o código-fonte correspondente conforme os termos da licença.
