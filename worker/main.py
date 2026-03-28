import asyncio
import json
import time

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware

from models import StressConfig
from engine import StressEngine

app = FastAPI(title="Loadforge Worker", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

active_engines: dict[str, StressEngine] = {}


@app.get("/health")
async def health():
    return {"status": "ok", "engine": "python-aiohttp", "active": len(active_engines)}


@app.post("/run")
async def run_test(config: StressConfig, request: Request):
    test_id = f"py-{int(time.time() * 1000)}"
    engine = StressEngine(config)
    active_engines[test_id] = engine

    async def event_stream():
        metrics_queue: asyncio.Queue = asyncio.Queue()
        completed_future: asyncio.Future = asyncio.get_event_loop().create_future()

        async def on_metrics(metrics: dict):
            await metrics_queue.put(metrics)

        async def on_completed(result: dict):
            if not completed_future.done():
                completed_future.set_result(result)

        engine.on_metrics(on_metrics)
        engine.on_completed(on_completed)

        yield f"data: {json.dumps({'type': 'started', 'testId': test_id})}\n\n"

        engine_task = asyncio.create_task(engine.run())

        try:
            while not completed_future.done():
                if await request.is_disconnected():
                    engine.abort()
                    break

                try:
                    metrics = await asyncio.wait_for(metrics_queue.get(), timeout=0.3)
                    yield f"data: {json.dumps({'type': 'metrics', 'testId': test_id, 'metrics': metrics})}\n\n"
                except asyncio.TimeoutError:
                    pass

            while not metrics_queue.empty():
                metrics = metrics_queue.get_nowait()
                yield f"data: {json.dumps({'type': 'metrics', 'testId': test_id, 'metrics': metrics})}\n\n"

            result = await engine_task
            yield f"data: {json.dumps({'type': 'completed', 'testId': test_id, 'result': result})}\n\n"

        except asyncio.CancelledError:
            engine.abort()
            yield f"data: {json.dumps({'type': 'error', 'testId': test_id, 'error': 'Test cancelled'})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'testId': test_id, 'error': str(exc)})}\n\n"
        finally:
            active_engines.pop(test_id, None)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/abort/{test_id}")
async def abort_test(test_id: str):
    engine = active_engines.get(test_id)
    if not engine:
        return {"error": "Test not found"}
    engine.abort()
    return {"message": "Abort signal sent"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=3002, log_level="info")
