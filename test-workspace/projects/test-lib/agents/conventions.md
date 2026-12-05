# Conventions of test-lib

Three rules that the components alone do not spell out.

## Controls live in a form field

Put a native `<input>` or `<textarea>` with `libInput` inside a `lib-form-field`. The label, hint and error go on the field (`label`, `hint`, `error`, `invalid`), not on the control. The field's own styles dress `libInput`, so a control outside a field looks unstyled. Anything in front of the control carries `libPrefix`, anything behind it `libSuffix`.

```html
<lib-form-field label="E-Mail" hint="We only use it for replies">
    <lib-icon libPrefix name="mail" />
    <input libInput type="email" required />
</lib-form-field>
```

## Radios live in a radio group

Put every `lib-radio` inside a `lib-radio-group`: a radio takes its name and its checked state from the group, and outside one it is a plain radio without a name. The group holds the selected value; bind it with `[(value)]` on the group, not on a radio, whose `value` is a plain input.

```html
<lib-radio-group name="size" [(value)]="size">
    <lib-radio value="s">Small</lib-radio>
    <lib-radio value="m">Medium</lib-radio>
</lib-radio-group>
```

## Providers set defaults, they are not required

`NotificationService` and `TimeAgoPipe` work as they are. `provideNotifications()` and `provideTimeAgo()` only change their app-wide defaults (notifications at the bottom right for 5000 ms, relative times in the long form), so add them to the application's providers only when those defaults do not fit.

```ts
providers: [provideNotifications({ position: 'top-right', duration: 8000 })];
```
