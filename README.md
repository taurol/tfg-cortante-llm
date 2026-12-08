# tfg-cortante-llm

Sistema de verificación a cortante de vigas de hormigón armado mediante modelos grandes de lenguaje y contraste determinista (FIUNA, 2026).

- Portal y anexos digitales: https://tfg-cortante.marcosariel-villalba.workers.dev
- Modelo ajustado (GGUF): https://huggingface.co/Taurol/LFM3-1.7B-Cortante-GGUF

## Estructura

- `engine/`: calculador determinista de cortante (Código Estructural 2021 y ABNT NBR 6118).
- `banco/`: banco de evaluación (200 episodios y soluciones de referencia).
- `evaluacion/`: contrato de evaluación, puntuación asimétrica y agregación.
- `corrida/`: ejecución, calculador, prompts (iniciales y revisados) y hojas de reglas.
- `entrenamiento/`: conjunto de ajuste, entrenamiento LoRA y curva por tamaño.
- `demo/`: aplicación web y pruebas.
- `nativa/`: aplicación de escritorio (Tauri y motor local).
