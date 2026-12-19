// TEST-ONLY bootstrap: admin user + fixed API token, one freestyle job, one offline agent.
import hudson.model.FreeStyleProject
import hudson.model.User
import hudson.security.FullControlOnceLoggedInAuthorizationStrategy
import hudson.security.HudsonPrivateSecurityRealm
import hudson.slaves.DumbSlave
import hudson.slaves.JNLPLauncher
import hudson.slaves.RetentionStrategy
import hudson.tasks.Shell
import jenkins.security.ApiTokenProperty
import jenkins.model.Jenkins

def jenkins = Jenkins.get()

def realm = new HudsonPrivateSecurityRealm(false)
realm.createAccount("admin", "it-admin-password")
jenkins.setSecurityRealm(realm)
def strategy = new FullControlOnceLoggedInAuthorizationStrategy()
strategy.setAllowAnonymousRead(false)
jenkins.setAuthorizationStrategy(strategy)

// Fixed token: 2-char version prefix "11" + 32 hex chars. Clients use it as the basic-auth password.
def admin = User.get("admin")
def prop = admin.getProperty(ApiTokenProperty)
prop.tokenStore.addFixedNewToken("checkstack-it", "11aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", null)
admin.save()

if (jenkins.getItem("it-freestyle") == null) {
  def job = jenkins.createProject(FreeStyleProject, "it-freestyle")
  job.getBuildersList().add(new Shell("echo checkstack-it"))
  job.save()
}

if (jenkins.getNode("it-offline-agent") == null) {
  def agent = new DumbSlave("it-offline-agent", "/tmp/it-offline-agent", new JNLPLauncher(true))
  agent.setNumExecutors(1)
  agent.setRetentionStrategy(new RetentionStrategy.Always())
  jenkins.addNode(agent)
}

jenkins.save()
