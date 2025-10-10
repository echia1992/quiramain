"use client"

/**
 * Honeypot field component
 * This field is hidden from real users but visible to bots
 * If this field is filled, the submission is from a bot
 */
const HoneypotField = () => {
  return (
    <div 
      style={{ 
        position: 'absolute', 
        left: '-9999px',
        width: '1px',
        height: '1px',
        overflow: 'hidden'
      }}
      aria-hidden="true"
      tabIndex="-1"
    >
      <label htmlFor="website_url">
        Website URL (do not fill this out)
      </label>
      <input
        type="text"
        name="website_url"
        id="website_url"
        autoComplete="off"
        tabIndex="-1"
      />
    </div>
  );
};

export default HoneypotField;