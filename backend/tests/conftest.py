import pytest

from app.config import load_settings
from app.corpus import load_documents
from app.evalset import load_questions


@pytest.fixture(scope="session")
def settings():
    return load_settings()


@pytest.fixture(scope="session")
def docs(settings):
    return load_documents(settings.docs_dir)


@pytest.fixture(scope="session")
def questions(settings):
    return load_questions(settings.questions_file)
