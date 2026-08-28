import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True

import version


class MavenVersionUpdateTest(unittest.TestCase):

    def test_updates_rayflow_coordinates_without_touching_third_party_dependency(self):
        pom = """\
<project>
  <groupId>com.rayflow</groupId>
  <artifactId>rayflow</artifactId>
  <version>1.2.0</version>
  <dependencies>
    <dependency>
      <groupId>com.rayflow</groupId>
      <artifactId>rayflow-common</artifactId>
      <version>1.2.0</version>
    </dependency>
    <dependency>
      <groupId>org.example</groupId>
      <artifactId>same-version-library</artifactId>
      <version>1.2.0</version>
    </dependency>
  </dependencies>
</project>
"""
        with tempfile.TemporaryDirectory() as temp_dir:
            pom_path = Path(temp_dir) / "pom.xml"
            pom_path.write_text(pom, encoding="utf-8")

            changed = version.update_maven_file_version(str(pom_path), "1.2.0", "1.3.0")
            updated = pom_path.read_text(encoding="utf-8")

        self.assertTrue(changed)
        self.assertIn("<artifactId>rayflow</artifactId>\n  <version>1.3.0</version>", updated)
        self.assertIn("<artifactId>rayflow-common</artifactId>\n      <version>1.3.0</version>", updated)
        self.assertIn("<artifactId>same-version-library</artifactId>\n      <version>1.2.0</version>", updated)


if __name__ == "__main__":
    unittest.main()
