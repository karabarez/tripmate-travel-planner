import { Link } from 'react-router-dom';

// Describes what this codebase actually does with data. Whoever runs a public copy of TripMate
// should add their name and a contact address, and have it checked for the laws that apply to them.

export default function Privacy() {
  return (
    <div className="container section page-top narrow-page prose">
      <h1>Privacy & your data</h1>
      <p className="muted">What TripMate stores, who can see it, and where it goes.</p>

      <h2>What we store</h2>
      <ul>
        <li><strong>Your account:</strong> name, email, and your password as a one-way hash (bcrypt). We can't read your password. Your UPI ID, if you add one, so friends can pay you.</li>
        <li><strong>Your trips:</strong> places, times, votes, expenses, payments, packing lists and notes.</li>
        <li><strong>Documents you upload:</strong> the file itself, and the text read from it (for example a PNR, seat, or passport expiry) so the group can search it.</li>
        <li><strong>Photos you add</strong> to a trip album, in a reduced size.</li>
        <li><strong>An activity log</strong> for each trip, showing who changed what. It can't be edited, so the group can trust it.</li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li>Only people on a trip can see that trip. Anyone else gets "not found", so they can't even tell it exists.</li>
        <li>Owners and editors can change the plan; viewers can look, vote, tick their packing and add photos.</li>
        <li>Passport and visa numbers are partly hidden on document cards. The full document is visible to everyone on the trip, so only upload what the group needs.</li>
        <li>An invite link lets whoever has it join the trip. Send links only to the people you mean, and turn them off in the Group tab when you're done.</li>
      </ul>

      <h2>Where data goes</h2>
      <ul>
        <li><strong>Reading documents and photos</strong> happens on TripMate's own server. The files aren't sent to another company for this.</li>
        <li><strong>Trip research:</strong> the destination and dates you search for are sent to Open-Meteo (weather) and to Wikivoyage, Wikipedia and Wikidata (places). Logging an expense in another currency asks an exchange-rate service for that day's rate (only the currency codes are sent). None of these get your name or email.</li>
        <li><strong>Place search</strong> in the trip timeline goes from your browser to OpenStreetMap.</li>
        <li><strong>If this site has an AI model switched on:</strong> the destination, dates, interests and notes you type in the planner, and the relevant parts of your documents when you ask a question about them, are sent to that model to write the answer. With a model that runs on TripMate's own server (Ollama), nothing leaves the server. With a hosted model (Claude by Anthropic, or another AI company's service), that company receives this text. Free tiers of some AI services may use what they receive to improve their products.</li>
        <li><strong>Flight and hotel links</strong> (Google Flights, Skyscanner, Booking.com and others) only share your search when you click them. TripMate doesn't book anything or take payments.</li>
        <li>No ads, no tracking, no analytics, and we don't sell data.</li>
      </ul>

      <h2>On your device</h2>
      <p>Your sign-in is kept in this browser, and the last trip you opened is saved so it works offline. Signing out clears both.</p>

      <h2>Deleting data</h2>
      <ul>
        <li>Anyone who uploaded a photo can delete it; editors can delete documents and expenses.</li>
        <li>The trip owner can delete a whole trip in the Group tab. That removes all of its documents, photos, expenses and lists for everyone, straight away.</li>
        <li>To delete your account, contact whoever runs this TripMate site.</li>
      </ul>

      <p className="muted small">TripMate is a student portfolio project. See also <Link to="/credits">photo credits</Link>.</p>
    </div>
  );
}
