# Filtros passivos em voz

Site Next.js (App Router, TypeScript, sem dependências além de React/Next) para simular
filtros passivos RC, RL e RLC aplicados a arquivos de voz.

## Rodar

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # gera site estático em ./out (output: "export")
```

## O que faz

- Carrega áudio (WAV, MP3, OGG, M4A…), grava do microfone ou usa um sinal sintético de demonstração
- Forma de onda original × filtrada, com zoom e posição
- Espectro (Welch, janela de Hann) antes × depois, do trecho visível, escala log ou linear
- Resposta |H(f)| teórica do circuito, do filtro digital equivalente e medida (depois − antes)
- Reprodução original/filtrado e download do WAV filtrado

## Circuitos

| Família | Passa-baixas | Passa-altas | Passa-faixa | Rejeita-faixa |
|---|---|---|---|---|
| RC | R série, saída em C | C série, saída em R | PA (C1,R1) + PB (R2,C2) em cascata, sem buffer | Duplo T |
| RL | L série, saída em R | R série, saída em L | PA (R1,L1) + PB (L2,R2) em cascata, sem buffer | — |
| RLC série | saída em C | saída em L | saída em R | saída em L+C |

## Modelo

- Fonte ideal e saída em aberto. As cascatas incluem o efeito de carga entre estágios.
- `lib/circuits.ts` monta H(s) por matrizes ABCD com polinômios em s (escadas série/derivação)
  e converte para filtro IIR pela transformação bilinear com pré-distorção na frequência
  característica.
- `lib/dsp.ts` aplica o IIR (forma direta II transposta, precisão dupla), calcula FFT/Welch,
  gera WAV e o sinal de demonstração.
- Áudio estéreo é convertido para mono. O navegador decodifica na taxa do AudioContext.

Para incluir um circuito novo, basta adicionar uma entrada em `CIRCUITS` com a escada de
componentes (`S(...)` = série, `G(...)` = derivação para o terra).

## Página `/ecg` — filtro passa-faixa em ECG

- Sinal fixo: `ecg_ruido.txt` (29 s, passo de tempo variável) reamostrado para 5 kHz por
  `scripts/gen_ecg.py`, que gera `lib/ecgData.ts` (int16 em base64). Rode de novo se o arquivo mudar.
- Circuito: passa-baixas RC (R₁, C₁) → buffer (ampop seguidor, ganho 1) → passa-altas RC (C₂, R₂).
  Com o buffer ideal, H = H_PB · H_PA. Valores iniciais: f_c = 40 Hz (PB) e 1 Hz (PA), R = 10 kΩ.
- Tempo: 4 gráficos (original, só PB, só PA, PB + PA) com zoom e posição compartilhados.
- Frequência: espectro e |H(f)| com eixo X linear (padrão) ou log e eixo Y em volts (padrão) ou dB.
