import { Notice } from '../Notice';
import Button from '../components/Button';
import '../theme.css';

export default function Overview() {
    return (
        <main className="studio">
            <header><strong>◒ Studio Noord</strong><span>Amsterdam, NL</span></header>
            <section className="poster">
                <div>
                    <span>Spring programme &nbsp; / &nbsp; 01–02</span>
                    <h1>Open studio</h1>
                    <p>Two days of talks and workshops on type, colour and form.</p>
                </div>
                <div className="print" aria-hidden="true"></div>
            </section>
            <section className="sessions">
                <Notice title="Type in motion" />
                <Notice title="Colour studies" date="March 15, Amsterdam" />
            </section>
            <footer>
                <span>Free entry · Registration required</span>
                <Button>Reserve a seat ↗</Button>
            </footer>
        </main>
    );
}
