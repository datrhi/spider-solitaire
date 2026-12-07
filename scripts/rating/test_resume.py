from pathlib import Path
import tempfile
import unittest
import evaluate
import sweep


class Resume(unittest.TestCase):
    def test_interrupted_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            evaluate.CACHE = sweep.CACHE = Path(tmp) / "cache"
            evaluate.compile_tools()
            job = (1, 5000, 3, False)
            expected = sweep.block(job)
            first = evaluate.evaluate((1, 5000, "panel"))
            checkpoint = evaluate.CACHE / "panel/1/5000.json"
            before = checkpoint.stat().st_mtime_ns
            # Interrupted before the next atomic rename: only a temporary
            # sibling exists. The whole range can be submitted again.
            (checkpoint.parent / "tmp-interrupted").write_text("{")
            sweep.sweep(1, 5000, 3, 2)
            self.assertEqual(before, checkpoint.stat().st_mtime_ns)
            self.assertEqual(expected, sweep.block(job))
            self.assertEqual(first, evaluate.evaluate((1, 5000, "panel")))
            checkpoint.unlink()
            self.assertEqual(first, evaluate.evaluate((1, 5000, "panel")))


if __name__ == "__main__":
    unittest.main()
