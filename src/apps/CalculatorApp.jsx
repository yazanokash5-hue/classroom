import { CalculatorPanel } from '../os/Calculator.jsx';
import { useKv } from '../lib/useKv.js';

export default function CalculatorApp() {
  const [history, setHistory] = useKv('calculator:history', []);
  return (
    <div className="calcapp">
      <div className="calcapp-shell">
        <CalculatorPanel history={history} onHistory={setHistory} />
        <p className="small muted calcapp-hint">
          Tip: calculations are recorded on this device profile only while the calculator app is open. The lock-screen calculator never records history.
        </p>
      </div>
    </div>
  );
}
