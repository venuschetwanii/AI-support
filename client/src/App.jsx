import {
  Alert,
  Button,
  Chip,
  Container,
  FormControlLabel,
  LinearProgress,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import example from '../../data/example.json';
import { parseMessages } from './parseMessages.js';

const COLUMNS = ['Message', 'Category', 'Priority', 'Action', 'Summary', 'Needs human', 'Confidence'];
const PRIORITY_COLORS = { P0: 'error', P1: 'warning', P2: 'info', P3: 'default' };
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const words = (value) => value.replaceAll('_', ' ');

async function api(path, options) {
  let response;
  try {
    response = await fetch(`/api/${path}`, options);
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? 'Cannot reach the server. Is it running?');
  return body;
}

function ResultRow({ result }) {
  const { message, decision, meta } = result;
  // Runs saved by older versions have no issues or contradictions.
  const { issues = [], contradictions = [] } = result;
  return (
    <TableRow sx={{ verticalAlign: 'top' }}>
      <TableCell sx={{ minWidth: 260, maxWidth: 380, overflowWrap: 'anywhere' }}>
        {message?.length > 200 ? (
          <details>
            <summary>{message.slice(0, 200)}…</summary>
            {message}
          </details>
        ) : (
          (message ?? 'No text')
        )}
        <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
          {result.id} · {meta.language}
        </Typography>
      </TableCell>
      <TableCell>{words(decision.category)}</TableCell>
      <TableCell>
        <Chip size="small" label={decision.priority} color={PRIORITY_COLORS[decision.priority]} />
      </TableCell>
      <TableCell>{words(decision.suggested_action)}</TableCell>
      <TableCell sx={{ minWidth: 260 }}>
        {decision.summary}
        {issues.length > 1 && (
          <ol style={{ margin: '8px 0 0', paddingLeft: 20 }}>
            {issues.map((issue, index) => (
              <li key={index}>
                <strong>
                  {issue.priority} {words(issue.category)}
                </strong>
                : {issue.summary} ({words(issue.suggested_action)})
              </li>
            ))}
          </ol>
        )}
      </TableCell>
      <TableCell>
        {decision.needs_human ? 'Yes' : 'No'}
        {meta.escalation_reasons.map((reason) => (
          <Typography key={reason} variant="caption" component="div" sx={{ color: 'text.secondary' }}>
            {words(reason)}
          </Typography>
        ))}
        {contradictions.map(({ detail }) => (
          <Typography key={detail} variant="caption" component="div" sx={{ color: 'error.main' }}>
            {words(detail)}
          </Typography>
        ))}
      </TableCell>
      <TableCell>{Math.round(decision.confidence * 100)}%</TableCell>
    </TableRow>
  );
}

export default function App() {
  const [input, setInput] = useState('');
  const [fileError, setFileError] = useState('');
  const [server, setServer] = useState(null); // { ready, run } from the backend
  const [serverError, setServerError] = useState('');
  const [starting, setStarting] = useState(false);
  const [humanOnly, setHumanOnly] = useState(false);
  const fileInput = useRef(null);

  const run = server?.run;
  const running = Boolean(run?.running);

  useEffect(() => {
    let timer;
    let stopped = false;
    async function refresh() {
      let again = running;
      try {
        const next = await api('results');
        if (stopped) return;
        setServer(next);
        setServerError('');
      } catch (e) {
        if (stopped) return;
        setServerError(e.message);
        again = true;
      }
      if (again) timer = setTimeout(refresh, 1000);
    }
    refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running]);

  async function analyze() {
    setStarting(true);
    try {
      setServer(
        await api('runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: input }),
      );
      setServerError('');
    } catch (e) {
      setServerError(e.message);
    } finally {
      setStarting(false);
    }
  }

  const results = run?.results ?? [];
  const needHuman = results.filter((r) => r.decision.needs_human);
  const urgent = results.filter((r) => ['P0', 'P1'].includes(r.decision.priority));
  const rows = (humanOnly ? needHuman : results).toSorted((a, b) =>
    a.decision.priority.localeCompare(b.decision.priority),
  );

  const { messages, error } = useMemo(() => {
    if (!input.trim()) return {};
    try {
      return { messages: parseMessages(input) };
    } catch (e) {
      return { error: e.message };
    }
  }, [input]);

  const unreadable = messages?.filter((m) => m.text === null).length;
  const problem = fileError || error;

  function changeInput(value) {
    setFileError('');
    setInput(value);
  }

  async function upload(event) {
    const file = event.target.files[0];
    event.target.value = ''; // lets the same file be picked again after it is fixed
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError(`${file.name} is larger than 5 MB.`);
      return;
    }
    try {
      changeInput(await file.text());
    } catch {
      setFileError(`Could not read ${file.name}.`);
    }
  }

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Typography variant="h4" component="h1">
        Message triage
      </Typography>
      <Typography sx={{ mb: 3, color: 'text.secondary' }}>
        Paste or upload customer messages to sort them by category and urgency.
      </Typography>

      <Paper variant="outlined" sx={{ p: 2, mb: 4 }}>
        <TextField
          label="Messages (JSON)"
          placeholder={'[{ "id": "1", "text": "I was charged twice" }]'}
          value={input}
          onChange={(event) => changeInput(event.target.value)}
          multiline
          minRows={6}
          maxRows={14}
          fullWidth
          slotProps={{
            inputLabel: { shrink: true },
            htmlInput: { spellCheck: false, style: { fontFamily: 'monospace', fontSize: 14 } },
          }}
        />

        <div aria-live="polite">
          {problem && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {problem}
            </Alert>
          )}
          {!problem && messages && (
            <Alert severity={unreadable ? 'warning' : 'success'} sx={{ mt: 2 }}>
              {messages.length} {messages.length === 1 ? 'message' : 'messages'} loaded.
              {unreadable > 0 && ` ${unreadable} cannot be read and will go to a human.`}
            </Alert>
          )}
        </div>

        <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 2, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button variant="outlined" onClick={() => fileInput.current.click()}>
            Upload .json
          </Button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={upload} />
          <Button onClick={() => changeInput(JSON.stringify(example, null, 2))}>Load example</Button>
          <Button
            variant="contained"
            onClick={analyze}
            disabled={!server?.ready || !messages || Boolean(problem) || running || starting}
            sx={{ ml: 'auto' }}
          >
            {running ? 'Analyzing…' : 'Analyze'}
          </Button>
        </Stack>
        {server && !server.ready && (
          <Alert severity="info" sx={{ mt: 2 }}>
            Analyze needs a Gemini key. Add GEMINI_API_KEY to the .env file and restart.
          </Alert>
        )}
        {serverError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {serverError}
          </Alert>
        )}
      </Paper>

      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
        Results
      </Typography>
      {running && (
        <LinearProgress
          variant="determinate"
          value={(results.length / run.total) * 100}
          aria-label="Messages analyzed"
          sx={{ mb: 1 }}
        />
      )}
      {server?.is_sample && (
        <Alert severity="info" sx={{ mb: 1 }}>
          Saved sample results. Your first run will replace them on this screen.
        </Alert>
      )}
      {run?.error && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          {run.error}
        </Alert>
      )}
      {run && (
        <Stack direction="row" spacing={3} useFlexGap sx={{ mb: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography>
            {results.length} of {run.total} analyzed
          </Typography>
          <Typography>{needHuman.length} need a human</Typography>
          <Typography>{urgent.length} urgent (P0 or P1)</Typography>
          <FormControlLabel
            control={<Switch checked={humanOnly} onChange={(event) => setHumanOnly(event.target.checked)} />}
            label="Needs human only"
          />
        </Stack>
      )}
      <TableContainer component={Paper} variant="outlined">
        <Table>
          <TableHead>
            <TableRow>
              {COLUMNS.map((column) => (
                <TableCell key={column}>{column}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((result) => (
              <ResultRow key={result.id} result={result} />
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length} align="center" sx={{ py: 6, color: 'text.secondary' }}>
                  {results.length > 0 ? 'No messages need a human.' : 'No results yet.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Container>
  );
}
