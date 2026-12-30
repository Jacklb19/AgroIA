# Imagen de entrenamiento del pronóstico para ModelArts. Guía: docs/alpa/modelarts.md
#   docker build -f infra/modelarts/Dockerfile --build-arg COMMIT_CODIGO=$(git rev-parse HEAD) -t alpa-modelo:$(git rev-parse HEAD) .
FROM python:3.11-slim
# Solo lo que usa el entrenamiento, con las versiones del CI. ModelArts no descarga paquetes al entrenar.
COPY requirements.lock /tmp/
# XGBoost trae 400 MB para tarjetas gráficas, que aquí no se usan.
RUN pip install --no-cache-dir -c /tmp/requirements.lock numpy pandas pyarrow scikit-learn xgboost sqlalchemy psycopg2-binary python-dotenv \
 && pip uninstall --yes nvidia-nccl-cu12 \
 && useradd --create-home --uid 1000 --gid 100 ma-user        # el usuario que exige ModelArts
WORKDIR /home/ma-user
COPY config config
COPY load/__init__.py load/db.py load/migrate.py load/
COPY models models
COPY infra/modelarts/entrenar.py .
ARG COMMIT_CODIGO
ENV COMMIT_CODIGO=$COMMIT_CODIGO PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
# En Linux, XGBoost con un hilo por núcleo pasa más tiempo coordinándolos que entrenando: con 22 tardó 25 veces más.
ENV OMP_NUM_THREADS=4
USER 1000
CMD ["python", "/home/ma-user/entrenar.py"]
