# Modelos HOMR

Pesos ONNX oficiais obtidos do release `onnx_checkpoints` do projeto [HOMR](https://github.com/liebharc/homr), fixados à versão usada pelo código-fonte consultado em 29 de novembro de 2026.

| Modelo | Função |
| --- | --- |
| `segnet_308-…onnx` | Segmentação da página em seis classes |
| `encoder_pytorch_model_617-…onnx` | Encoder visual de cada pauta normalizada |
| `decoder_pytorch_model_617-…onnx` | Decoder autoregressivo dos tokens musicais |
| `staff_relations_pdmx2-…onnx` | Relação vertical entre pautas |
| `staff_pieces_h1-…onnx` | Junção horizontal de fragmentos de pauta |
| `numbers_v1.onnx` | Reconhecimento de números e fórmulas de compasso |

Os modelos são redistribuídos conforme os termos e avisos do projeto HOMR. Consulte a [licença principal](../LICENSE) e o [repositório original](https://github.com/liebharc/homr) para informações sobre código, pesos e dados de treinamento.

`vocabulary.json` contém, na ordem dos índices do checkpoint, os vocabulários de ritmo, altura, acidente, posição, articulação e ligadura usados pelo decoder.
