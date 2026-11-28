# Regénération des documents

Python 3 et ReportLab sont nécessaires pour le rapport et les graphes SVG/PDF. Node.js et pptxgenjs sont nécessaires au PPTX.

```powershell
python -m pip install -r docs/requirements.txt
python docs/generate_final_docs.py
npm install --prefix docs
node docs/generate_presentation.cjs
```

La première commande de génération crée le rapport 5 pages, la présentation PDF et les diagrammes PDF/SVG. La seconde génère le PPTX de 13 diapositives. Les graphiques de performance ne sont pas synthétisés sans données : installez `scripts/requirements-plots.txt` puis lancez `scripts/plot-performance.py` après les vraies expériences k6.
