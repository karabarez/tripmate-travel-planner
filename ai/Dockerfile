FROM python:3.12-slim

# System libraries the photo reader (OpenCV + ONNX Runtime) needs on a slim image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libglib2.0-0 libgomp1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

# Unprivileged user. /models is where the search models download on first use;
# it belongs to this user so the named volume mounted there is writable.
RUN useradd --create-home --uid 1000 tripmate \
 && mkdir -p /models && chown tripmate:tripmate /models
ENV MODELS_DIR=/models
USER tripmate

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
