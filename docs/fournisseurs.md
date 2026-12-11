# Fournisseurs d'IA et de voix

Home Assistant n'est requis que si tu le choisis comme fournisseur.

| Fonction | Fournisseurs possibles |
| --- | --- |
| Réponses | Home Assistant (AI Task), API compatible OpenAI, Anthropic |
| Écoute (transcription) | Pipeline Assist de Home Assistant, API compatible OpenAI (Whisper) |
| Parole | Piper ou tout moteur TTS de Home Assistant, API compatible OpenAI |

Les images adressées au bot sont analysées si le fournisseur les accepte (réglage **Analyser les images**).

## Home Assistant (AI Task)

Choisis « Home Assistant » et renseigne une entité de génération de texte, par exemple `ai_task.google_ai_task`. Le bot utilise AI Task sans outil domotique : il ne peut rien contrôler chez toi.

## API compatible OpenAI

Fonctionne avec toute API qui expose `/chat/completions`. Renseigne l'adresse, la clé et le modèle :

| Service | Adresse |
| --- | --- |
| OpenAI | `https://api.openai.com/v1` |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Ollama (local) | `http://localhost:11434/v1` (pas de clé) |
| OpenRouter | `https://openrouter.ai/api/v1` |

Cette même API sert à l'écoute (`/audio/transcriptions`) et à la parole (`/audio/speech`) si tu les choisis.

## Anthropic

Renseigne ta clé et le modèle voulu.

## Vérifier

Sur le tableau de bord, **Tester l'IA** envoie une requête de test et affiche le délai de réponse ou la nature de l'erreur. Les erreurs HTTP n'exposent jamais ta clé.
