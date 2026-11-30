# Architecture

The React interface sends an uploaded video and optional table corners to the
Express API. Multer stores the file, Express runs the Python/OpenCV script,
and PostgreSQL stores the match and detected shot records.

```mermaid
flowchart LR
    User --> React
    React --> Express
    Express --> Multer
    Multer --> PythonCV
    PythonCV --> JSON
    JSON --> Express
    Express --> PostgreSQL
    PostgreSQL --> History
    History --> React
```
