from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path
from uuid import UUID

from .document_files import FORMATS, write_result


def limit_parser() -> None:
    import resource

    memory = int(os.environ.get("DOCUMENT_PARSE_MEMORY_MB", "192")) * 1024 * 1024
    cpu = int(os.environ.get("DOCUMENT_PARSE_CPU_SECONDS", "10"))
    resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
    resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def process_queue(root: Path, timeout: int) -> None:
    results = root / "results"
    results.mkdir(parents=True, exist_ok=True)
    for source in sorted((root / "incoming").glob("*")):
        try:
            if source.suffix[1:] not in FORMATS or str(UUID(source.stem)) != source.stem:
                continue
        except ValueError:
            continue
        result = results / (source.stem + ".json")
        phase = results / (source.stem + ".phase")
        if result.exists():
            continue

        write_result(phase, {"status": "scanning"})
        try:
            subprocess.run(
                [sys.executable, "-m", "trajectory_backend.document_parser",
                 str(source), str(result), str(phase)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                preexec_fn=limit_parser if sys.platform == "linux" else None,
                timeout=timeout,
                check=True,
            )
        except (subprocess.SubprocessError, OSError):
            write_result(result, {"status": "failed", "code": "DOCUMENT_PROCESSING_FAILED"})
        finally:
            if not source.exists():
                result.unlink(missing_ok=True)
                phase.unlink(missing_ok=True)


def main() -> None:
    root = Path(os.environ.get("STORAGE_DOCUMENT_ROOT", "storage-documents")).resolve()
    timeout = int(os.environ.get("DOCUMENT_PARSE_TIMEOUT_SECONDS", "20"))
    while True:
        process_queue(root, timeout)
        time.sleep(0.5)


if __name__ == "__main__":
    main()
