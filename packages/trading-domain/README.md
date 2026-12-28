# Trading domain

Pure deterministic domain logic and paper risk checks. This package has no broker, network, database, or LLM dependency.

Risk is fail-closed: all checks must pass. The API always invokes this layer before creating an order. Live execution is intentionally not implemented. Current caps are conservative prototype defaults and must be configurable and reviewed before real deployment.
